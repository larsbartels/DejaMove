import { useEffect, useMemo, useState } from 'react';
import type { Side, VariantSegment } from '../types';
import {
  buildRepertoireTree,
  collectAncestorIds,
  collectExpandableIds,
  formatSideBadge,
  formatVariantScoreSummary,
  type RepertoireTreeNode,
} from '../utils/repertoireTree';

interface RepertoireTreeProps {
  segments: VariantSegment[];
  selectedId: string | null;
  boardMatchedIds?: Set<string>;
  recordingMode: boolean;
  search: string;
  activeTag: string | null;
  onSelectSegment: (segment: VariantSegment) => void;
}

const SIDE_FILTER_OPTIONS: Array<{ value: 'all' | Side; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'white', label: 'White' },
  { value: 'black', label: 'Black' },
];

export function RepertoireTree({
  segments,
  selectedId,
  boardMatchedIds,
  recordingMode,
  search,
  activeTag,
  onSelectSegment,
}: RepertoireTreeProps) {
  const [sideFilter, setSideFilter] = useState<'all' | Side>('all');
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());

  const { roots, hasActiveFilter, matchCount, autoExpandIds } = useMemo(
    () => buildRepertoireTree(segments, { search, activeTag, sideFilter }),
    [segments, search, activeTag, sideFilter],
  );

  const expandableIds = useMemo(() => collectExpandableIds(roots), [roots]);

  useEffect(() => {
    const targets = new Set<string>();
    if (selectedId && !recordingMode) {
      targets.add(selectedId);
    }
    if (boardMatchedIds) {
      for (const id of boardMatchedIds) {
        targets.add(id);
      }
    }
    if (targets.size === 0) return;

    const ancestorsToOpen = new Set<string>();
    for (const targetId of targets) {
      for (const ancestorId of collectAncestorIds(segments, targetId)) {
        ancestorsToOpen.add(ancestorId);
      }
    }
    if (ancestorsToOpen.size === 0) return;

    setCollapsedIds((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const ancestorId of ancestorsToOpen) {
        if (next.delete(ancestorId)) {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [selectedId, recordingMode, boardMatchedIds, segments]);

  const toggleCollapsed = (segmentId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(segmentId)) {
        next.delete(segmentId);
      } else {
        next.add(segmentId);
      }
      return next;
    });
  };

  const expandAll = () => {
    setCollapsedIds(new Set());
  };

  const collapseAll = () => {
    setCollapsedIds(new Set(expandableIds));
  };

  const anyExpandableCollapsed = useMemo(() => {
    for (const id of expandableIds) {
      if (collapsedIds.has(id)) return true;
    }
    return false;
  }, [expandableIds, collapsedIds]);

  const allExpandableCollapsed = useMemo(() => {
    if (expandableIds.size === 0) return false;
    for (const id of expandableIds) {
      if (!collapsedIds.has(id)) return false;
    }
    return true;
  }, [expandableIds, collapsedIds]);

  const renderNode = (node: RepertoireTreeNode) => {
    const seg = node.segment;
    const isSelected = !recordingMode && selectedId === seg.id;
    const isOnBoard = Boolean(boardMatchedIds?.has(seg.id));
    const hasChildren = node.children.length > 0;
    const isCollapsed = hasChildren && collapsedIds.has(seg.id);
    const showChildren =
      hasChildren && (!isCollapsed || (hasActiveFilter && autoExpandIds.has(seg.id)));
    const isContextOnly = hasActiveFilter && !node.isMatch;

    return (
      <div key={node.nodeKey} className="tree-node">
        <div className="tree-row">
          {hasChildren ? (
            <button
              type="button"
              className="tree-toggle"
              aria-expanded={showChildren}
              aria-label={showChildren ? `Collapse ${node.fullLabel}` : `Expand ${node.fullLabel}`}
              title={showChildren ? 'Collapse branches' : 'Expand branches'}
              onClick={(e) => {
                e.stopPropagation();
                toggleCollapsed(seg.id);
              }}
            >
              {showChildren ? '▾' : '▸'}
            </button>
          ) : (
            <span className="tree-leaf-dot" aria-hidden="true">
              •
            </span>
          )}

          <button
            type="button"
            className={`tree-item ${isSelected ? 'active' : ''} ${isOnBoard ? 'on-board' : ''} ${isContextOnly ? 'context-only' : ''}`}
            onClick={() => onSelectSegment(seg)}
          >
            <div className="tree-item-header">
              <span className={`side-badge ${seg.side}`}>{formatSideBadge(seg.side)}</span>
              <span className="tree-item-name" title={node.fullLabel}>
                {node.label}
              </span>
              {isOnBoard && (
                <span
                  className="tree-on-board-dot"
                  title="Current board position is in this variant"
                  aria-label="On board"
                />
              )}
            </div>

            <div className="tree-item-meta">
              {node.movePreview && (
                <span className="tree-move-preview" title={node.movePreview}>
                  {node.movePreview}
                </span>
              )}
              <span className="score-badge">{formatVariantScoreSummary(seg)}</span>
              <span className="tree-ply-count">{seg.moves.length}p</span>
              {!showChildren && node.descendantCount > 0 && (
                <span
                  className="tree-branch-pill"
                  title={`${node.descendantCount} nested variant${node.descendantCount === 1 ? '' : 's'}`}
                >
                  +{node.descendantCount}
                </span>
              )}
              {node.isTransposition && (
                <span
                  className="tree-transposition-pill"
                  title={`Transposition: ${seg.parentIds.length} parent lines lead here`}
                >
                  ⇄ {seg.parentIds.length}
                </span>
              )}
            </div>

            {(seg.tags?.length ?? 0) > 0 && (
              <div className="variant-tags-row">
                {seg.tags!.map((tag) => (
                  <span key={tag} className="tag-pill">
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </button>
        </div>

        {showChildren && (
          <div className={`tree-children ${node.depth >= 4 ? 'deep' : ''}`}>
            {node.children.map((child) => renderNode(child))}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="tree-toolbar">
        <div className="tree-side-filters" role="group" aria-label="Filter variants by side">
          {SIDE_FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`tree-filter-pill ${sideFilter === opt.value ? 'active' : ''}`}
              onClick={() => setSideFilter(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {expandableIds.size > 0 && (
          <div className="tree-collapse-actions">
            <button
              type="button"
              className="tree-collapse-btn"
              disabled={!anyExpandableCollapsed}
              title="Expand all branches"
              onClick={expandAll}
            >
              Expand
            </button>
            <button
              type="button"
              className="tree-collapse-btn"
              disabled={allExpandableCollapsed}
              title="Collapse all branches"
              onClick={collapseAll}
            >
              Collapse
            </button>
          </div>
        )}
      </div>

      {hasActiveFilter && segments.length > 0 && (
        <div className="tree-match-summary">
          {matchCount === 1 ? '1 matching variant' : `${matchCount} matching variants`}
        </div>
      )}

      <div className="variant-tree">
        {segments.length === 0 ? (
          <p className="muted">No variants yet. Click + New to create one.</p>
        ) : roots.length === 0 ? (
          <p className="muted">No variants match the current filters.</p>
        ) : (
          roots.map((root) => renderNode(root))
        )}
      </div>
    </>
  );
}
