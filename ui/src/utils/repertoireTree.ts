import type { PositionMatch, Side, VariantSegment, VariantSide } from '../types';

export const INITIAL_NORMALIZED_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -';

export interface TreeFilterOptions {
  search: string;
  activeTag: string | null;
  sideFilter: 'all' | Side;
}

export interface RepertoireTreeNode {
  nodeKey: string;
  segment: VariantSegment;
  label: string;
  fullLabel: string;
  movePreview: string;
  depth: number;
  isMatch: boolean;
  isTransposition: boolean;
  descendantCount: number;
  children: RepertoireTreeNode[];
}

export interface RepertoireTreeResult {
  roots: RepertoireTreeNode[];
  hasActiveFilter: boolean;
  matchCount: number;
  autoExpandIds: Set<string>;
}

/** Returns the display label for a variant segment. */
export function getVariantLabel(seg: VariantSegment): string {
  return seg.displayName || seg.name || 'Variant';
}

/** Formats a compact badge label for a variant's side. */
export function formatSideBadge(side: VariantSide): string {
  if (side === 'white') return 'W';
  if (side === 'black') return 'B';
  return 'W/B';
}

/** Formats a summary score string for single-side or both-sides variants. */
export function formatVariantScoreSummary(seg: VariantSegment): string {
  if (seg.side === 'both') {
    const w = Math.round(seg.effectiveWhiteScore ?? seg.whiteStats?.score ?? seg.stats.score);
    const b = Math.round(seg.effectiveBlackScore ?? seg.blackStats?.score ?? 0);
    return `W ${w}% · B ${b}%`;
  }
  return `${Math.round(seg.effectiveScore ?? seg.stats.score)}%`;
}

/** Formats a concise move preview from a segment's starting FEN and initial SAN moves. */
export function formatMovePreview(seg: VariantSegment, maxPlies = 3): string {
  if (seg.moves.length === 0 || maxPlies <= 0) {
    return '';
  }

  const fenFields = seg.startFen.trim().split(/\s+/);
  let sideToMove: Side = fenFields[1] === 'b' ? 'black' : 'white';
  const parsedFullmove = fenFields[5] ? Number.parseInt(fenFields[5], 10) : 1;
  let moveNum = Number.isFinite(parsedFullmove) && parsedFullmove > 0 ? parsedFullmove : 1;

  const limit = Math.min(maxPlies, seg.moves.length);
  const parts: string[] = [];

  for (let i = 0; i < limit; i += 1) {
    const san = seg.moves[i].san;
    if (sideToMove === 'white') {
      parts.push(`${moveNum}. ${san}`);
      sideToMove = 'black';
    } else {
      parts.push(i === 0 ? `${moveNum}... ${san}` : san);
      sideToMove = 'white';
      moveNum += 1;
    }
  }

  const preview = parts.join(' ');
  return seg.moves.length > limit ? `${preview}…` : preview;
}

/**
 * Computes the tree display label for a node, stripping a redundant parent prefix on unnamed
 * child variants while preserving full names on explicitly named variants.
 */
export function getTreeNodeLabel(seg: VariantSegment, parentSeg: VariantSegment | null): string {
  const full = getVariantLabel(seg);
  if (parentSeg && !seg.name.trim()) {
    const prefix = `${getVariantLabel(parentSeg)} - `;
    if (full.startsWith(prefix)) {
      const stripped = full.slice(prefix.length).trim();
      if (stripped.length > 0) {
        return stripped;
      }
    }
  }
  return full;
}

/** Evaluates whether a variant segment matches the active side, tag, and text search filters. */
export function matchesVariantFilter(seg: VariantSegment, filter: TreeFilterOptions): boolean {
  if (filter.sideFilter !== 'all') {
    if (seg.side !== filter.sideFilter && seg.side !== 'both') {
      return false;
    }
  }

  const segTags = seg.tags ?? [];
  const activeTagLower = filter.activeTag?.toLowerCase() ?? null;
  if (activeTagLower && !segTags.some((t) => t.toLowerCase() === activeTagLower)) {
    return false;
  }

  const q = filter.search.trim().toLowerCase();
  if (!q) {
    return true;
  }

  if (q.startsWith('#')) {
    const tagQuery = q.slice(1).trim();
    if (!tagQuery) {
      return segTags.length > 0;
    }
    return segTags.some((t) => t.toLowerCase().includes(tagQuery));
  }

  const label = getVariantLabel(seg).toLowerCase();
  if (label.includes(q)) {
    return true;
  }

  if (segTags.some((t) => t.toLowerCase().includes(q))) {
    return true;
  }

  const movesText = seg.moves
    .map((m) => m.san)
    .join(' ')
    .toLowerCase();
  return movesText.includes(q);
}

/** Projects the flat repertoire DAG segments into a cycle-safe tree with optional filter context. */
export function buildRepertoireTree(
  segments: VariantSegment[],
  filter: TreeFilterOptions,
): RepertoireTreeResult {
  const segmentById = new Map<string, VariantSegment>();
  for (const seg of segments) {
    segmentById.set(seg.id, seg);
  }

  let rootSegments = segments.filter((seg) => seg.parentIds.every((pid) => !segmentById.has(pid)));
  if (rootSegments.length === 0 && segments.length > 0) {
    rootSegments = segments;
  }

  const hasActiveFilter = Boolean(
    filter.search.trim() || filter.activeTag || filter.sideFilter !== 'all',
  );
  const autoExpandIds = new Set<string>();
  const matchedIds = new Set<string>();

  const buildNode = (
    seg: VariantSegment,
    parentSeg: VariantSegment | null,
    parentPath: string,
    depth: number,
    ancestry: Set<string>,
  ): RepertoireTreeNode | null => {
    const nodeKey = parentPath ? `${parentPath}/${seg.id}` : seg.id;
    const isMatch = matchesVariantFilter(seg, filter);
    if (isMatch) {
      matchedIds.add(seg.id);
    }

    const nextAncestry = new Set(ancestry);
    nextAncestry.add(seg.id);

    const children: RepertoireTreeNode[] = [];
    for (const childId of seg.childIds) {
      if (nextAncestry.has(childId)) {
        continue;
      }
      const childSeg = segmentById.get(childId);
      if (!childSeg) {
        continue;
      }
      const childNode = buildNode(childSeg, seg, nodeKey, depth + 1, nextAncestry);
      if (childNode) {
        children.push(childNode);
      }
    }

    if (hasActiveFilter && !isMatch && children.length === 0) {
      return null;
    }

    if (hasActiveFilter && children.length > 0) {
      autoExpandIds.add(seg.id);
    }

    const descendantCount = children.reduce((sum, child) => sum + 1 + child.descendantCount, 0);

    return {
      nodeKey,
      segment: seg,
      label: getTreeNodeLabel(seg, parentSeg),
      fullLabel: getVariantLabel(seg),
      movePreview: formatMovePreview(seg),
      depth,
      isMatch,
      isTransposition: seg.parentIds.length > 1,
      descendantCount,
      children,
    };
  };

  const roots: RepertoireTreeNode[] = [];
  for (const rootSeg of rootSegments) {
    const rootNode = buildNode(rootSeg, null, '', 0, new Set());
    if (rootNode) {
      roots.push(rootNode);
    }
  }

  return {
    roots,
    hasActiveFilter,
    matchCount: matchedIds.size,
    autoExpandIds,
  };
}

/** Collects all ancestor segment IDs of `targetId` across the repertoire DAG. */
export function collectAncestorIds(segments: VariantSegment[], targetId: string): Set<string> {
  const segmentById = new Map<string, VariantSegment>();
  for (const seg of segments) {
    segmentById.set(seg.id, seg);
  }

  const ancestors = new Set<string>();
  const target = segmentById.get(targetId);
  if (!target) {
    return ancestors;
  }

  const queue = [...target.parentIds];
  while (queue.length > 0) {
    const pid = queue.shift()!;
    if (pid === targetId || ancestors.has(pid)) {
      continue;
    }
    const parent = segmentById.get(pid);
    if (!parent) {
      continue;
    }
    ancestors.add(pid);
    for (const grandParentId of parent.parentIds) {
      if (!ancestors.has(grandParentId)) {
        queue.push(grandParentId);
      }
    }
  }

  return ancestors;
}

/** Collects all segment IDs in the tree that have one or more child nodes. */
export function collectExpandableIds(nodes: RepertoireTreeNode[]): Set<string> {
  const ids = new Set<string>();
  const stack = [...nodes];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node.children.length > 0) {
      ids.add(node.segment.id);
      for (const child of node.children) {
        stack.push(child);
      }
    }
  }
  return ids;
}

/**
 * Resolves which variant segment IDs should be highlighted green as matching the board's current
 * position while avoiding false positives on branch-point child starts and initial position.
 */
export function resolveBoardMatchedSegmentIds(
  matches: PositionMatch[],
  currentNormalizedFen: string | undefined,
  selectedSegmentId: string | null,
  isExploring: boolean,
): Set<string> {
  if (matches.length === 0) {
    return new Set();
  }

  const nonStart = matches.filter((m) => m.matchKind !== 'start');
  if (nonStart.length > 0) {
    return new Set(nonStart.map((m) => m.segmentId));
  }

  if (currentNormalizedFen === INITIAL_NORMALIZED_FEN) {
    if (
      !isExploring &&
      selectedSegmentId &&
      matches.some((m) => m.segmentId === selectedSegmentId)
    ) {
      return new Set([selectedSegmentId]);
    }
    return new Set();
  }

  return new Set(matches.map((m) => m.segmentId));
}
