import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowDownUp,
  ArrowLeftRight,
  ArrowUp,
  BookmarkPlus,
  Building2,
  Copy,
  Grid,
  Info,
  Layers,
  Plus,
  RotateCw,
  ScanLine,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  ConnectorLineStyle,
  ConnectorRouting,
  DiagramConnection,
  DiagramDocument,
  DiagramObject,
  DiagramThemeId,
  FloorRoom,
  FragmentKind,
  MeasurementUnit,
  SequenceMessageType,
  SurfaceTextureId,
} from '../../types/diagram';
import { DIAGRAM_THEMES, PROTOCOL_STYLES, SWATCH_COLORS } from '../../engine/themes';
import { LayoutDirection, validateDiagram } from '../../engine/layout';
import {
  formatArea,
  formatLength,
  getDimensionInputSuffix,
  inputValueToMeters,
  isUSUnit,
  metersToInputValue,
} from '../../engine/geometry';
import { makeId } from '../../engine/templates';
import {
  ASSET_COLOR_SWATCHES,
  FLOOR_COLOR_SWATCHES,
  SURFACE_TEXTURE_MAP,
  WALL_COLOR_SWATCHES,
} from '../../engine/floor3dMaterials';
import { getDefaultAsset3DMetrics } from '../../engine/floor3dAssets';
import {
  addFloorLevel,
  deleteFloorLevel,
  ensureFloorLevels,
  moveFloorLevelOrder,
  renameFloorLevel,
  switchFloorLevel,
  updateFloorLevelHeight,
} from '../../engine/floorLevels';
import { SurfaceMaterialPicker } from './SurfaceMaterialPicker';
import {
  InteractiveAsset3DPreview,
  InteractiveOpening3DPreview,
} from './Asset3DPreview';

interface RightPropertiesPanelProps {
  doc: DiagramDocument;
  darkMode?: boolean;
  selectedObject: DiagramObject | null;
  selectedConnection: DiagramConnection | null;
  selectedParticipantId: string | null;
  selectedMessageIds: string[];
  selectedFragmentId: string | null;
  selectedFloorItem: { kind: 'wall' | 'opening' | 'room' | 'furniture'; id: string } | null;
  onUpdateDoc: (next: DiagramDocument, recordHistory?: boolean) => void;
  onApplyLayout: (dir: LayoutDirection) => void;
  onFocusObject: (id: string) => void;
  onSaveAsTemplate: () => void;
  onEditFloorItemInBuilder?: (item: { kind: 'furniture' | 'opening'; id: string }) => void;
  onSaveFloorItemAsComponent?: (item: { kind: 'furniture' | 'opening'; id: string }) => void;
  onOpenFloorScanModal?: () => void;
  onClearFloorSelection?: () => void;
  readOnly?: boolean;
}

export const RightPropertiesPanel: React.FC<RightPropertiesPanelProps> = ({
  doc,
  darkMode = false,
  selectedObject,
  selectedConnection,
  selectedParticipantId,
  selectedMessageIds,
  selectedFragmentId,
  selectedFloorItem,
  onUpdateDoc,
  onApplyLayout,
  onFocusObject,
  onSaveAsTemplate,
  onEditFloorItemInBuilder,
  onSaveFloorItemAsComponent,
  onOpenFloorScanModal,
  onClearFloorSelection,
  readOnly = false,
}) => {
  const issues = useMemo(() => validateDiagram(doc), [doc]);

  const updateObj = (patch: Partial<DiagramObject>, record = true) => {
    if (!selectedObject || readOnly) return;
    onUpdateDoc(
      {
        ...doc,
        objects: doc.objects.map((o) =>
          o.id === selectedObject.id ? { ...o, ...patch } : o
        ),
      },
      record
    );
  };

  const updateObjStyle = (patch: Partial<DiagramObject['style']>) => {
    if (!selectedObject || readOnly) return;
    updateObj({ style: { ...selectedObject.style, ...patch } }, true);
  };

  const updateObjMeta = (patch: Partial<DiagramObject['metadata']>) => {
    if (!selectedObject || readOnly) return;
    updateObj({ metadata: { ...selectedObject.metadata, ...patch } }, true);
  };

  const updateConn = (patch: Partial<DiagramConnection>) => {
    if (!selectedConnection || readOnly) return;
    onUpdateDoc(
      {
        ...doc,
        connections: doc.connections.map((c) =>
          c.id === selectedConnection.id ? { ...c, ...patch } : c
        ),
      },
      true
    );
  };

  // ==========================================
  // 1. Sequence Diagram Selection Properties
  // ==========================================
  if (doc.type === 'sequence' && doc.sequence) {
    const seq = doc.sequence;
    const participant = selectedParticipantId
      ? seq.participants.find((p) => p.id === selectedParticipantId)
      : null;
    const message =
      selectedMessageIds.length === 1
        ? seq.messages.find((m) => m.id === selectedMessageIds[0])
        : null;
    const fragment = selectedFragmentId
      ? seq.fragments.find((f) => f.id === selectedFragmentId)
      : null;

    if (participant) {
      return (
        <aside className="w-72 h-full shrink-0 bg-white dark:bg-[#0C121E] border-l border-slate-200 dark:border-slate-800/80 overflow-y-auto p-4 space-y-5">
          <div>
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Participant
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Lifeline identity and header styling
            </p>
          </div>

          <div className="space-y-3">
            <label className="block">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Name</span>
              <input
                type="text"
                value={participant.name}
                disabled={readOnly}
                onChange={(e) =>
                  onUpdateDoc(
                    {
                      ...doc,
                      sequence: {
                        ...seq,
                        participants: seq.participants.map((p) =>
                          p.id === participant.id ? { ...p, name: e.target.value } : p
                        ),
                      },
                    },
                    true
                  )
                }
                className="mt-1 w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="block">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Subtitle / Tech</span>
              <input
                type="text"
                value={participant.subtitle ?? ''}
                disabled={readOnly}
                onChange={(e) =>
                  onUpdateDoc(
                    {
                      ...doc,
                      sequence: {
                        ...seq,
                        participants: seq.participants.map((p) =>
                          p.id === participant.id ? { ...p, subtitle: e.target.value } : p
                        ),
                      },
                    },
                    true
                  )
                }
                placeholder="e.g. REST Gateway"
                className="mt-1 w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none text-slate-900 dark:text-slate-100"
              />
            </label>

            <div>
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400 block mb-1.5">
                Accent Color
              </span>
              <div className="flex flex-wrap gap-1.5">
                {SWATCH_COLORS.map((sw) => (
                  <button
                    key={sw.name}
                    type="button"
                    disabled={readOnly}
                    onClick={() =>
                      onUpdateDoc(
                        {
                          ...doc,
                          sequence: {
                            ...seq,
                            participants: seq.participants.map((p) =>
                              p.id === participant.id ? { ...p, color: sw.stroke } : p
                            ),
                          },
                        },
                        true
                      )
                    }
                    className={`w-6 h-6 rounded-md border ${
                      participant.color === sw.stroke ? 'ring-2 ring-teal-500 ring-offset-1 dark:ring-offset-[#0C121E]' : ''
                    }`}
                    style={{ backgroundColor: sw.stroke, borderColor: sw.stroke }}
                    title={sw.name}
                  />
                ))}
              </div>
            </div>

            {!readOnly && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    const note = {
                      id: makeId('sn'),
                      text: 'Add callout note...',
                      participantId: participant.id,
                      afterOrder: Math.max(0, seq.messages.length - 1),
                      placement: 'right' as const,
                    };
                    onUpdateDoc({ ...doc, sequence: { ...seq, notes: [...seq.notes, note] } }, true);
                  }}
                  className="w-full py-1.5 px-3 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Attach Lifeline Note
                </button>
              </div>
            )}
          </div>
        </aside>
      );
    }

    if (message) {
      return (
        <aside className="w-72 h-full shrink-0 bg-white dark:bg-[#0C121E] border-l border-slate-200 dark:border-slate-800/80 overflow-y-auto p-4 space-y-4">
          <div>
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Sequence Call #{message.order + 1}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Message semantics & API contract
            </p>
          </div>

          <div className="space-y-3">
            <label className="block">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Label</span>
              <input
                type="text"
                value={message.label}
                disabled={readOnly}
                onChange={(e) =>
                  onUpdateDoc(
                    {
                      ...doc,
                      sequence: {
                        ...seq,
                        messages: seq.messages.map((m) =>
                          m.id === message.id ? { ...m, label: e.target.value } : m
                        ),
                      },
                    },
                    true
                  )
                }
                className="mt-1 w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="block">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Message Type</span>
              <select
                value={message.type}
                disabled={readOnly}
                onChange={(e) =>
                  onUpdateDoc(
                    {
                      ...doc,
                      sequence: {
                        ...seq,
                        messages: seq.messages.map((m) =>
                          m.id === message.id
                            ? { ...m, type: e.target.value as SequenceMessageType }
                            : m
                        ),
                      },
                    },
                    true
                  )
                }
                className="mt-1 w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none text-slate-900 dark:text-slate-100"
              >
                <option value="sync">Synchronous Call</option>
                <option value="async">Asynchronous Call</option>
                <option value="return">Return Message (Dashed)</option>
                <option value="self">Self Message</option>
                <option value="event">Event Publication</option>
              </select>
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className="col-span-1">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Method</span>
                <select
                  value={message.method ?? ''}
                  disabled={readOnly}
                  onChange={(e) =>
                    onUpdateDoc(
                      {
                        ...doc,
                        sequence: {
                          ...seq,
                          messages: seq.messages.map((m) =>
                            m.id === message.id
                              ? { ...m, method: e.target.value as typeof m.method }
                              : m
                          ),
                        },
                      },
                      true
                    )
                  }
                  className="mt-1 w-full px-1.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none text-slate-900 dark:text-slate-100"
                >
                  <option value="">—</option>
                  <option value="GET">GET</option>
                  <option value="POST">POST</option>
                  <option value="PUT">PUT</option>
                  <option value="DELETE">DEL</option>
                  <option value="EVENT">EVT</option>
                  <option value="SQL">SQL</option>
                </select>
              </label>
              <label className="col-span-2">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Endpoint / Op</span>
                <input
                  type="text"
                  value={message.endpoint ?? ''}
                  disabled={readOnly}
                  placeholder="/api/auth/login"
                  onChange={(e) =>
                    onUpdateDoc(
                      {
                        ...doc,
                        sequence: {
                          ...seq,
                          messages: seq.messages.map((m) =>
                            m.id === message.id ? { ...m, endpoint: e.target.value } : m
                          ),
                        },
                      },
                      true
                    )
                  }
                  className="mt-1 w-full px-2 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>

            <label className="block">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Request Payload (JSON)</span>
              <textarea
                rows={4}
                value={message.requestPayload ?? ''}
                disabled={readOnly}
                placeholder='{"id": "usr_123"}'
                onChange={(e) =>
                  onUpdateDoc(
                    {
                      ...doc,
                      sequence: {
                        ...seq,
                        messages: seq.messages.map((m) =>
                          m.id === message.id ? { ...m, requestPayload: e.target.value } : m
                        ),
                      },
                    },
                    true
                  )
                }
                className="mt-1 w-full px-2.5 py-1.5 text-[11px] font-mono rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="block">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Response Payload (JSON)</span>
              <textarea
                rows={3}
                value={message.responsePayload ?? ''}
                disabled={readOnly}
                placeholder='{"status": "ok"}'
                onChange={(e) =>
                  onUpdateDoc(
                    {
                      ...doc,
                      sequence: {
                        ...seq,
                        messages: seq.messages.map((m) =>
                          m.id === message.id ? { ...m, responsePayload: e.target.value } : m
                        ),
                      },
                    },
                    true
                  )
                }
                className="mt-1 w-full px-2.5 py-1.5 text-[11px] font-mono rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>
        </aside>
      );
    }

    if (fragment) {
      return (
        <aside className="w-72 h-full shrink-0 bg-white dark:bg-[#0C121E] border-l border-slate-200 dark:border-slate-800/80 overflow-y-auto p-4 space-y-4">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Combined Fragment
          </h3>
          <label className="block">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Operator</span>
            <select
              value={fragment.kind}
              disabled={readOnly}
              onChange={(e) =>
                onUpdateDoc(
                  {
                    ...doc,
                    sequence: {
                      ...seq,
                      fragments: seq.fragments.map((f) =>
                        f.id === fragment.id ? { ...f, kind: e.target.value as FragmentKind } : f
                      ),
                    },
                  },
                  true
                )
              }
              className="mt-1 w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
            >
              <option value="alt">alt (Alternative)</option>
              <option value="opt">opt (Optional)</option>
              <option value="loop">loop (Iteration)</option>
              <option value="par">par (Parallel)</option>
              <option value="break">break</option>
              <option value="critical">critical</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Guard Expression</span>
            <input
              type="text"
              value={fragment.guard}
              disabled={readOnly}
              onChange={(e) =>
                onUpdateDoc(
                  {
                    ...doc,
                    sequence: {
                      ...seq,
                      fragments: seq.fragments.map((f) =>
                        f.id === fragment.id ? { ...f, guard: e.target.value } : f
                      ),
                    },
                  },
                  true
                )
              }
              className="mt-1 w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Else Branch (Optional)</span>
            <input
              type="text"
              value={fragment.elseGuard ?? ''}
              disabled={readOnly}
              placeholder="e.g. token expired"
              onChange={(e) =>
                onUpdateDoc(
                  {
                    ...doc,
                    sequence: {
                      ...seq,
                      fragments: seq.fragments.map((f) =>
                        f.id === fragment.id ? { ...f, elseGuard: e.target.value || undefined } : f
                      ),
                    },
                  },
                  true
                )
              }
              className="mt-1 w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
            />
          </label>
        </aside>
      );
    }
  }

  // ==========================================
  // 2. Floor Plan Selection Properties
  // ==========================================
  if (doc.type === 'floorplan' && doc.floorplan && selectedFloorItem) {
    const fp = doc.floorplan;
    const unitSuffix = getDimensionInputSuffix(fp.unit);
    const dimStep = fp.unit === 'mm' ? 50 : fp.unit === 'cm' ? 5 : 0.1;
    const dimMin = fp.unit === 'mm' ? 300 : fp.unit === 'cm' ? 30 : isUSUnit(fp.unit) ? 1 : 0.3;

    if (selectedFloorItem.kind === 'room') {
      const room = fp.rooms.find((r) => r.id === selectedFloorItem.id);
      if (room) {
        return (
          <aside className="w-72 h-full shrink-0 bg-white dark:bg-[#0C121E] border-l border-slate-200 dark:border-slate-800/80 overflow-y-auto p-4 space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Room &amp; Floor</h3>
              <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                Area: {formatArea(room.areaSqM, fp.unit)}
              </p>
            </div>
            <label className="block">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Room Name</span>
              <input
                type="text"
                value={room.name}
                disabled={readOnly}
                onChange={(e) =>
                  onUpdateDoc(
                    {
                      ...doc,
                      floorplan: {
                        ...fp,
                        rooms: fp.rooms.map((r) =>
                          r.id === room.id ? { ...r, name: e.target.value } : r
                        ),
                      },
                    },
                    true
                  )
                }
                className="mt-1 w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none text-slate-900 dark:text-slate-100"
              />
            </label>

            <SurfaceMaterialPicker
              title="Floor Texture & Color"
              target="floor"
              selectedTexture={(room.floorMaterial || 'hardwood') as SurfaceTextureId}
              selectedColor={room.color || '#FFFFFF'}
              colorSwatches={FLOOR_COLOR_SWATCHES}
              disabled={readOnly}
              onChangeTexture={(tex) =>
                onUpdateDoc(
                  {
                    ...doc,
                    floorplan: {
                      ...fp,
                      rooms: fp.rooms.map((r) =>
                        r.id === room.id
                          ? {
                              ...r,
                              floorMaterial: tex as FloorRoom['floorMaterial'],
                              color:
                                r.color === '#F8FAFC' || r.color === '#F0F9FF' || r.color === '#F0FDFA'
                                  ? '#FFFFFF'
                                  : r.color,
                            }
                          : r
                      ),
                    },
                  },
                  true
                )
              }
              onChangeColor={(hex) =>
                onUpdateDoc(
                  {
                    ...doc,
                    floorplan: {
                      ...fp,
                      rooms: fp.rooms.map((r) => (r.id === room.id ? { ...r, color: hex } : r)),
                    },
                  },
                  true
                )
              }
            />
          </aside>
        );
      }
    }

    if (selectedFloorItem.kind === 'furniture') {
      const f = fp.furniture.find((item) => item.id === selectedFloorItem.id);
      if (f) {
        const metrics = getDefaultAsset3DMetrics(f.type);
        const curHeight = f.height ?? metrics.height;
        const curTex = f.texture ?? metrics.defaultTexture;

        return (
          <aside className="w-72 h-full shrink-0 bg-white dark:bg-[#0C121E] border-l border-slate-200 dark:border-slate-800/80 overflow-y-auto p-4 space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Asset &amp; 3D Model
              </h3>
              <p className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
                {formatLength(f.width, fp.unit)} × {formatLength(f.depth, fp.unit)} × {formatLength(curHeight, fp.unit)}
              </p>
            </div>

            {/* Interactive Rotatable 3D Asset Preview */}
            <InteractiveAsset3DPreview furniture={f} darkMode={darkMode} />

            {/* Edit 2D/3D Structure & Save as Reusable Component */}
            {!readOnly && (onEditFloorItemInBuilder || onSaveFloorItemAsComponent) && (
              <div className="grid grid-cols-2 gap-1.5">
                {onEditFloorItemInBuilder && (
                  <button
                    type="button"
                    onClick={() => onEditFloorItemInBuilder({ kind: 'furniture', id: f.id })}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080D16] text-slate-700 dark:text-slate-200 hover:border-teal-500/60 hover:text-teal-700 dark:hover:text-teal-300 transition-colors"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                    <span>Edit 2D/3D</span>
                  </button>
                )}
                {onSaveFloorItemAsComponent && (
                  <button
                    type="button"
                    onClick={() => onSaveFloorItemAsComponent({ kind: 'furniture', id: f.id })}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-teal-600 hover:bg-teal-700 text-white transition-colors"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    <span>Save Asset</span>
                  </button>
                )}
              </div>
            )}

            <label className="block">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Label</span>
              <input
                type="text"
                value={f.label}
                disabled={readOnly}
                onChange={(e) =>
                  onUpdateDoc(
                    {
                      ...doc,
                      floorplan: {
                        ...fp,
                        furniture: fp.furniture.map((it) =>
                          it.id === f.id ? { ...it, label: e.target.value } : it
                        ),
                      },
                    },
                    true
                  )
                }
                className="mt-1 w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none text-slate-900 dark:text-slate-100"
              />
            </label>

            <div className="grid grid-cols-3 gap-1.5">
              <label>
                <span className="text-[10px] font-medium text-slate-600 dark:text-slate-400">
                  W ({unitSuffix})
                </span>
                <input
                  type="number"
                  step={dimStep}
                  min={dimMin}
                  value={metersToInputValue(f.width, fp.unit)}
                  disabled={readOnly}
                  onChange={(e) =>
                    onUpdateDoc(
                      {
                        ...doc,
                        floorplan: {
                          ...fp,
                          furniture: fp.furniture.map((it) =>
                            it.id === f.id
                              ? {
                                  ...it,
                                  width: Math.max(0.25, inputValueToMeters(Number(e.target.value), fp.unit)),
                                }
                              : it
                          ),
                        },
                      },
                      true
                    )
                  }
                  className="mt-1 w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
                />
              </label>
              <label>
                <span className="text-[10px] font-medium text-slate-600 dark:text-slate-400">
                  D ({unitSuffix})
                </span>
                <input
                  type="number"
                  step={dimStep}
                  min={dimMin}
                  value={metersToInputValue(f.depth, fp.unit)}
                  disabled={readOnly}
                  onChange={(e) =>
                    onUpdateDoc(
                      {
                        ...doc,
                        floorplan: {
                          ...fp,
                          furniture: fp.furniture.map((it) =>
                            it.id === f.id
                              ? {
                                  ...it,
                                  depth: Math.max(0.25, inputValueToMeters(Number(e.target.value), fp.unit)),
                                }
                              : it
                          ),
                        },
                      },
                      true
                    )
                  }
                  className="mt-1 w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
                />
              </label>
              <label>
                <span className="text-[10px] font-medium text-slate-600 dark:text-slate-400">
                  H ({unitSuffix})
                </span>
                <input
                  type="number"
                  step={dimStep}
                  min={0.05}
                  value={metersToInputValue(curHeight, fp.unit)}
                  disabled={readOnly}
                  onChange={(e) =>
                    onUpdateDoc(
                      {
                        ...doc,
                        floorplan: {
                          ...fp,
                          furniture: fp.furniture.map((it) =>
                            it.id === f.id
                              ? {
                                  ...it,
                                  height: Math.max(0.05, inputValueToMeters(Number(e.target.value), fp.unit)),
                                }
                              : it
                          ),
                        },
                      },
                      true
                    )
                  }
                  className="mt-1 w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Rotation ({f.rotation}°)
                </span>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() =>
                    onUpdateDoc(
                      {
                        ...doc,
                        floorplan: {
                          ...fp,
                          furniture: fp.furniture.map((it) =>
                            it.id === f.id ? { ...it, rotation: (it.rotation + 45) % 360 } : it
                          ),
                        },
                      },
                      true
                    )
                  }
                  className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <RotateCw className="w-3 h-3" />
                  <span>+45°</span>
                </button>
              </div>
              <input
                type="range"
                min={0}
                max={355}
                step={5}
                value={f.rotation}
                disabled={readOnly}
                onChange={(e) =>
                  onUpdateDoc(
                    {
                      ...doc,
                      floorplan: {
                        ...fp,
                        furniture: fp.furniture.map((it) =>
                          it.id === f.id ? { ...it, rotation: Number(e.target.value) } : it
                        ),
                      },
                    },
                    false
                  )
                }
                className="w-full accent-teal-600"
              />
            </div>

            <SurfaceMaterialPicker
              title="Asset Material & Color"
              target="asset"
              selectedTexture={curTex}
              selectedColor={f.color || SURFACE_TEXTURE_MAP[curTex].defaultTint}
              colorSwatches={ASSET_COLOR_SWATCHES}
              disabled={readOnly}
              onChangeTexture={(tex) =>
                onUpdateDoc(
                  {
                    ...doc,
                    floorplan: {
                      ...fp,
                      furniture: fp.furniture.map((it) =>
                        it.id === f.id
                          ? {
                              ...it,
                              texture: tex,
                              color: SURFACE_TEXTURE_MAP[tex]?.defaultTint ?? it.color,
                            }
                          : it
                      ),
                    },
                  },
                  true
                )
              }
              onChangeColor={(hex) =>
                onUpdateDoc(
                  {
                    ...doc,
                    floorplan: {
                      ...fp,
                      furniture: fp.furniture.map((it) =>
                        it.id === f.id ? { ...it, color: hex } : it
                      ),
                    },
                  },
                  true
                )
              }
            />
          </aside>
        );
      }
    }

    if (selectedFloorItem.kind === 'wall') {
      const w = fp.walls.find((item) => item.id === selectedFloorItem.id);
      if (w) {
        const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
        const curHeight = w.height ?? fp.wallHeight ?? 2.75;
        const curTex = w.texture ?? 'plaster';
        const curColor = w.color || (w.kind === 'exterior' ? '#EAECEF' : '#F6F5F1');

        return (
          <aside className="w-72 h-full shrink-0 bg-white dark:bg-[#0C121E] border-l border-slate-200 dark:border-slate-800/80 overflow-y-auto p-4 space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Wall Segment</h3>
              <p className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
                Length: {formatLength(len, fp.unit)} · Height: {formatLength(curHeight, fp.unit)}
              </p>
            </div>
            <label className="block">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Wall Type</span>
              <select
                value={w.kind}
                disabled={readOnly}
                onChange={(e) => {
                  const kind = e.target.value as 'exterior' | 'interior';
                  onUpdateDoc(
                    {
                      ...doc,
                      floorplan: {
                        ...fp,
                        walls: fp.walls.map((it) =>
                          it.id === w.id
                            ? { ...it, kind, thickness: kind === 'exterior' ? 0.22 : 0.14 }
                            : it
                        ),
                      },
                    },
                    true
                  );
                }}
                className="mt-1 w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
              >
                <option value="exterior">
                  {isUSUnit(fp.unit) ? 'Exterior Wall (8.5 in)' : 'Exterior Wall (22 cm)'}
                </option>
                <option value="interior">
                  {isUSUnit(fp.unit) ? 'Interior Partition (5.5 in)' : 'Interior Partition (14 cm)'}
                </option>
              </select>
            </label>

            <label className="block">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Wall Height ({unitSuffix})
              </span>
              <input
                type="number"
                step={dimStep}
                min={0.5}
                value={metersToInputValue(curHeight, fp.unit)}
                disabled={readOnly}
                onChange={(e) =>
                  onUpdateDoc(
                    {
                      ...doc,
                      floorplan: {
                        ...fp,
                        walls: fp.walls.map((it) =>
                          it.id === w.id
                            ? {
                                ...it,
                                height: Math.max(0.8, inputValueToMeters(Number(e.target.value), fp.unit)),
                              }
                            : it
                        ),
                      },
                    },
                    true
                  )
                }
                className="mt-1 w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
              />
            </label>

            <SurfaceMaterialPicker
              title="Wall Finish & Paint Color"
              target="wall"
              selectedTexture={curTex}
              selectedColor={curColor}
              colorSwatches={WALL_COLOR_SWATCHES}
              disabled={readOnly}
              onChangeTexture={(tex) =>
                onUpdateDoc(
                  {
                    ...doc,
                    floorplan: {
                      ...fp,
                      walls: fp.walls.map((it) =>
                        it.id === w.id
                          ? {
                              ...it,
                              texture: tex,
                              color:
                                tex === 'brick' || tex === 'stone' || tex === 'hardwood' || tex === 'walnut'
                                  ? SURFACE_TEXTURE_MAP[tex].defaultTint
                                  : it.color ?? SURFACE_TEXTURE_MAP[tex].defaultTint,
                            }
                          : it
                      ),
                    },
                  },
                  true
                )
              }
              onChangeColor={(hex) =>
                onUpdateDoc(
                  {
                    ...doc,
                    floorplan: {
                      ...fp,
                      walls: fp.walls.map((it) => (it.id === w.id ? { ...it, color: hex } : it)),
                    },
                  },
                  true
                )
              }
            />

            {!readOnly && fp.walls.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  onUpdateDoc(
                    {
                      ...doc,
                      floorplan: {
                        ...fp,
                        walls: fp.walls.map((it) => ({
                          ...it,
                          color: curColor,
                          texture: curTex,
                        })),
                      },
                    },
                    true
                  )
                }
                className="w-full py-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111928] hover:border-teal-500/60 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition-colors"
              >
                Apply Wall Finish to All Walls
              </button>
            )}
          </aside>
        );
      }
    }

    if (selectedFloorItem.kind === 'opening') {
      const op = fp.openings.find((item) => item.id === selectedFloorItem.id);
      if (op) {
        const isWin = op.kind === 'window';
        const curH = op.height ?? (isWin ? 1.35 : 2.12);
        const curSill = op.sillHeight ?? 0.9;
        const curTex = op.texture ?? (isWin ? 'solid' : 'hardwood');
        const curColor = op.color || (isWin ? '#F8FAFC' : '#B98A5D');

        return (
          <aside className="w-72 h-full shrink-0 bg-white dark:bg-[#0C121E] border-l border-slate-200 dark:border-slate-800/80 overflow-y-auto p-4 space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 capitalize">
                {op.label || op.kind.replace('-', ' ')}
              </h3>
              <p className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
                {formatLength(op.width, fp.unit)} wide × {formatLength(curH, fp.unit)} tall
              </p>
            </div>

            {/* Interactive Rotatable 3D Opening Cutaway Preview */}
            <InteractiveOpening3DPreview opening={op} darkMode={darkMode} />

            {/* Edit in Builder & Save as Reusable Component */}
            {!readOnly && (onEditFloorItemInBuilder || onSaveFloorItemAsComponent) && (
              <div className="grid grid-cols-2 gap-1.5">
                {onEditFloorItemInBuilder && (
                  <button
                    type="button"
                    onClick={() => onEditFloorItemInBuilder({ kind: 'opening', id: op.id })}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080D16] text-slate-700 dark:text-slate-200 hover:border-teal-500/60 hover:text-teal-700 dark:hover:text-teal-300 transition-colors"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                    <span>Edit 2D/3D</span>
                  </button>
                )}
                {onSaveFloorItemAsComponent && (
                  <button
                    type="button"
                    onClick={() => onSaveFloorItemAsComponent({ kind: 'opening', id: op.id })}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-teal-600 hover:bg-teal-700 text-white transition-colors"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    <span>Save Asset</span>
                  </button>
                )}
              </div>
            )}

            <label className="block">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Label
              </span>
              <input
                type="text"
                value={op.label ?? ''}
                placeholder={op.kind.replace('-', ' ')}
                disabled={readOnly}
                onChange={(e) =>
                  onUpdateDoc(
                    {
                      ...doc,
                      floorplan: {
                        ...fp,
                        openings: fp.openings.map((it) =>
                          it.id === op.id ? { ...it, label: e.target.value } : it
                        ),
                      },
                    },
                    true
                  )
                }
                className="mt-1 w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none text-slate-900 dark:text-slate-100"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label>
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Width ({unitSuffix})
                </span>
                <input
                  type="number"
                  step={dimStep}
                  min={dimMin}
                  value={metersToInputValue(op.width, fp.unit)}
                  disabled={readOnly}
                  onChange={(e) =>
                    onUpdateDoc(
                      {
                        ...doc,
                        floorplan: {
                          ...fp,
                          openings: fp.openings.map((it) =>
                            it.id === op.id
                              ? { ...it, width: Math.max(0.45, inputValueToMeters(Number(e.target.value), fp.unit)) }
                              : it
                          ),
                        },
                      },
                      true
                    )
                  }
                  className="mt-1 w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
                />
              </label>
              <label>
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Height ({unitSuffix})
                </span>
                <input
                  type="number"
                  step={dimStep}
                  min={0.4}
                  value={metersToInputValue(curH, fp.unit)}
                  disabled={readOnly}
                  onChange={(e) =>
                    onUpdateDoc(
                      {
                        ...doc,
                        floorplan: {
                          ...fp,
                          openings: fp.openings.map((it) =>
                            it.id === op.id
                              ? { ...it, height: Math.max(0.4, inputValueToMeters(Number(e.target.value), fp.unit)) }
                              : it
                          ),
                        },
                      },
                      true
                    )
                  }
                  className="mt-1 w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
                />
              </label>
            </div>

            {isWin && (
              <>
                <label className="block">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Sill Height ({unitSuffix})
                  </span>
                  <input
                    type="number"
                    step={dimStep}
                    min={0}
                    value={metersToInputValue(curSill, fp.unit)}
                    disabled={readOnly}
                    onChange={(e) =>
                      onUpdateDoc(
                        {
                          ...doc,
                          floorplan: {
                            ...fp,
                            openings: fp.openings.map((it) =>
                              it.id === op.id
                                ? { ...it, sillHeight: Math.max(0, inputValueToMeters(Number(e.target.value), fp.unit)) }
                                : it
                            ),
                          },
                        },
                        true
                      )
                    }
                    className="mt-1 w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label>
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Cols (Panes)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={6}
                      value={op.mullionsX ?? (op.width > 1.2 ? 2 : 1)}
                      disabled={readOnly}
                      onChange={(e) =>
                        onUpdateDoc(
                          {
                            ...doc,
                            floorplan: {
                              ...fp,
                              openings: fp.openings.map((it) =>
                                it.id === op.id
                                  ? {
                                      ...it,
                                      mullionsX: Math.max(1, Math.min(6, parseInt(e.target.value, 10) || 1)),
                                    }
                                  : it
                              ),
                            },
                          },
                          true
                        )
                      }
                      className="mt-1 w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
                    />
                  </label>
                  <label>
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Rows (Panes)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={4}
                      value={op.mullionsY ?? 1}
                      disabled={readOnly}
                      onChange={(e) =>
                        onUpdateDoc(
                          {
                            ...doc,
                            floorplan: {
                              ...fp,
                              openings: fp.openings.map((it) =>
                                it.id === op.id
                                  ? {
                                      ...it,
                                      mullionsY: Math.max(1, Math.min(4, parseInt(e.target.value, 10) || 1)),
                                    }
                                  : it
                              ),
                            },
                          },
                          true
                        )
                      }
                      className="mt-1 w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
                    />
                  </label>
                </div>
              </>
            )}

            <SurfaceMaterialPicker
              title={isWin ? 'Window Frame Finish' : 'Door & Frame Finish'}
              target="asset"
              selectedTexture={curTex}
              selectedColor={curColor}
              colorSwatches={ASSET_COLOR_SWATCHES}
              disabled={readOnly}
              onChangeTexture={(tex) =>
                onUpdateDoc(
                  {
                    ...doc,
                    floorplan: {
                      ...fp,
                      openings: fp.openings.map((it) =>
                        it.id === op.id
                          ? { ...it, texture: tex, color: SURFACE_TEXTURE_MAP[tex]?.defaultTint ?? it.color }
                          : it
                      ),
                    },
                  },
                  true
                )
              }
              onChangeColor={(hex) =>
                onUpdateDoc(
                  {
                    ...doc,
                    floorplan: {
                      ...fp,
                      openings: fp.openings.map((it) => (it.id === op.id ? { ...it, color: hex } : it)),
                    },
                  },
                  true
                )
              }
            />
          </aside>
        );
      }
    }
  }

  // ==========================================
  // 3. Standard Object Properties
  // ==========================================
  if (selectedObject) {
    return (
      <aside className="w-72 h-full shrink-0 bg-white dark:bg-[#0C121E] border-l border-slate-200 dark:border-slate-800/80 overflow-y-auto p-4 space-y-5">
        <div>
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Selected Object
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
            {selectedObject.type}
          </p>
        </div>

        {/* Content */}
        <div className="space-y-3">
          <label className="block">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Label</span>
            <input
              type="text"
              value={selectedObject.label}
              disabled={readOnly}
              onChange={(e) => updateObj({ label: e.target.value })}
              className="mt-1 w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none text-slate-900 dark:text-slate-100"
            />
          </label>

          {selectedObject.category !== 'entity' && (
            <label className="block">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Subtitle</span>
              <input
                type="text"
                value={selectedObject.metadata.subtitle ?? ''}
                disabled={readOnly}
                placeholder="Optional descriptor"
                onChange={(e) => updateObjMeta({ subtitle: e.target.value || undefined })}
                className="mt-1 w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none text-slate-900 dark:text-slate-100"
              />
            </label>
          )}
        </div>

        {/* Geometry */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Geometry</div>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['X', 'x'],
                ['Y', 'y'],
                ['W', 'width'],
                ['H', 'height'],
              ] as const
            ).map(([lbl, key]) => (
              <label key={key} className="flex items-center gap-1.5 bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none rounded-md px-2 py-1">
                <span className="text-[10.5px] font-mono text-slate-400">{lbl}</span>
                <input
                  type="number"
                  value={Math.round(selectedObject[key])}
                  disabled={readOnly}
                  onChange={(e) => updateObj({ [key]: Number(e.target.value) })}
                  className="w-full text-xs font-mono tabular-nums bg-transparent text-slate-900 dark:text-slate-100 outline-none text-right"
                />
              </label>
            ))}
          </div>
        </div>

        {/* Appearance */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Appearance</div>
          <div className="flex flex-wrap gap-1.5">
            {SWATCH_COLORS.map((sw) => (
              <button
                key={sw.name}
                type="button"
                disabled={readOnly}
                onClick={() =>
                  updateObjStyle({ fill: sw.fill, stroke: sw.stroke, textColor: sw.text })
                }
                className="w-6 h-6 rounded-md border transition-transform hover:scale-105"
                style={{ backgroundColor: sw.fill, borderColor: sw.stroke, borderWidth: 2 }}
                title={sw.name}
              />
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Radius</span>
              <input
                type="number"
                min={0}
                max={40}
                value={selectedObject.style.borderRadius}
                disabled={readOnly}
                onChange={(e) => updateObjStyle({ borderRadius: Number(e.target.value) })}
                className="mt-1 w-full px-2 py-1 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
              />
            </label>
            <label>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Opacity</span>
              <input
                type="number"
                min={0.1}
                max={1}
                step={0.1}
                value={selectedObject.style.opacity}
                disabled={readOnly}
                onChange={(e) => updateObjStyle({ opacity: Number(e.target.value) })}
                className="mt-1 w-full px-2 py-1 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
              />
            </label>
          </div>
        </div>

        {/* Architecture Metadata */}
        {doc.type === 'architecture' && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Architecture Metadata
            </div>
            <label className="block">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Technology</span>
              <input
                type="text"
                value={selectedObject.metadata.technology ?? ''}
                disabled={readOnly}
                placeholder="e.g. PostgreSQL 16"
                onChange={(e) => updateObjMeta({ technology: e.target.value || undefined })}
                className="mt-1 w-full px-2 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Environment</span>
              <select
                value={selectedObject.metadata.environment ?? 'production'}
                disabled={readOnly}
                onChange={(e) =>
                  updateObjMeta({
                    environment: e.target.value as DiagramObject['metadata']['environment'],
                  })
                }
                className="mt-1 w-full px-2 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
              >
                <option value="production">Production</option>
                <option value="staging">Staging</option>
                <option value="dev">Development</option>
                <option value="local">Local</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Owner / Team</span>
              <input
                type="text"
                value={selectedObject.metadata.owner ?? ''}
                disabled={readOnly}
                placeholder="e.g. Platform Core"
                onChange={(e) => updateObjMeta({ owner: e.target.value || undefined })}
                className="mt-1 w-full px-2 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
              />
            </label>
          </div>
        )}

        {/* ERD Fields Editor */}
        {selectedObject.category === 'entity' && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Columns
              </span>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => {
                    const nextFields = [
                      ...(selectedObject.metadata.fields ?? []),
                      { id: makeId('f'), name: 'new_col', type: 'varchar', key: '' as const },
                    ];
                    updateObj({
                      height: Math.max(selectedObject.height, 44 + nextFields.length * 26),
                      metadata: { ...selectedObject.metadata, fields: nextFields },
                    });
                  }}
                  className="text-xs text-teal-600 dark:text-teal-400 hover:text-teal-700 dark:hover:text-teal-300 flex items-center gap-0.5 font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              )}
            </div>
            <div className="space-y-1.5">
              {(selectedObject.metadata.fields ?? []).map((f) => (
                <div key={f.id} className="flex items-center gap-1">
                  <select
                    value={f.key ?? ''}
                    disabled={readOnly}
                    onChange={(e) => {
                      const next = (selectedObject.metadata.fields ?? []).map((item) =>
                        item.id === f.id ? { ...item, key: e.target.value as typeof f.key } : item
                      );
                      updateObjMeta({ fields: next });
                    }}
                    className="w-12 px-1 py-1 text-[10.5px] font-mono rounded bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
                  >
                    <option value="">—</option>
                    <option value="PK">PK</option>
                    <option value="FK">FK</option>
                  </select>
                  <input
                    type="text"
                    value={f.name}
                    disabled={readOnly}
                    onChange={(e) => {
                      const next = (selectedObject.metadata.fields ?? []).map((item) =>
                        item.id === f.id ? { ...item, name: e.target.value } : item
                      );
                      updateObjMeta({ fields: next });
                    }}
                    className="flex-1 min-w-0 px-1.5 py-1 text-[11px] font-mono rounded bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={f.type}
                    disabled={readOnly}
                    onChange={(e) => {
                      const next = (selectedObject.metadata.fields ?? []).map((item) =>
                        item.id === f.id ? { ...item, type: e.target.value } : item
                      );
                      updateObjMeta({ fields: next });
                    }}
                    className="w-16 px-1.5 py-1 text-[10.5px] font-mono rounded bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
                  />
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = (selectedObject.metadata.fields ?? []).filter((item) => item.id !== f.id);
                        updateObjMeta({ fields: next });
                      }}
                      className="p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </aside>
    );
  }

  // ==========================================
  // 4. Connection Properties
  // ==========================================
  if (selectedConnection) {
    return (
      <aside className="w-72 h-full shrink-0 bg-white dark:bg-[#0C121E] border-l border-slate-200 dark:border-slate-800/80 overflow-y-auto p-4 space-y-4">
        <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Connector</h3>
        <label className="block">
          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Label</span>
          <input
            type="text"
            value={selectedConnection.label ?? ''}
            disabled={readOnly}
            placeholder="e.g. Yes, HTTPS, 1:N"
            onChange={(e) => updateConn({ label: e.target.value || undefined })}
            className="mt-1 w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
          />
        </label>

        {doc.type === 'architecture' && (
          <label className="block">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Protocol Semantics
            </span>
            <select
              value={selectedConnection.protocol ?? ''}
              disabled={readOnly}
              onChange={(e) => {
                const proto = e.target.value;
                const preset = PROTOCOL_STYLES[proto];
                if (preset) {
                  updateConn({
                    protocol: proto,
                    label: proto,
                    color: preset.color,
                    lineStyle: preset.lineStyle,
                  });
                } else {
                  updateConn({ protocol: undefined });
                }
              }}
              className="mt-1 w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
            >
              <option value="">Custom</option>
              {Object.entries(PROTOCOL_STYLES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Routing</span>
            <select
              value={selectedConnection.routing}
              disabled={readOnly}
              onChange={(e) => updateConn({ routing: e.target.value as ConnectorRouting })}
              className="mt-1 w-full px-2 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
            >
              <option value="orthogonal">Orthogonal</option>
              <option value="curved">Curved</option>
              <option value="straight">Straight</option>
            </select>
          </label>
          <label>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Line Style</span>
            <select
              value={selectedConnection.lineStyle}
              disabled={readOnly}
              onChange={(e) => updateConn({ lineStyle: e.target.value as ConnectorLineStyle })}
              className="mt-1 w-full px-2 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
            >
              <option value="solid">Solid</option>
              <option value="dashed">Dashed</option>
              <option value="dotted">Dotted</option>
            </select>
          </label>
        </div>

        <label className="block">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Arrowhead</span>
          <select
            value={selectedConnection.arrowEnd}
            disabled={readOnly}
            onChange={(e) =>
              updateConn({ arrowEnd: e.target.value as DiagramConnection['arrowEnd'] })
            }
            className="mt-1 w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
          >
            <option value="arrow">Solid Arrow</option>
            <option value="open">Open Arrow</option>
            <option value="crow">Crow's Foot (1:N)</option>
            <option value="none">None</option>
          </select>
        </label>
      </aside>
    );
  }

  // ==========================================
  // 5. Diagram-Level Settings (Nothing Selected)
  // ==========================================
  return (
    <aside className="w-72 h-full shrink-0 bg-white dark:bg-[#0C121E] border-l border-slate-200 dark:border-slate-800/80 overflow-y-auto p-4 space-y-5">
      <div>
        <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
          Diagram Settings
        </h3>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Theme, layout, and canvas behavior
        </p>
      </div>

      {/* Visual Themes (PRD 11.4) */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          Diagram Theme
        </div>
        <div className="grid grid-cols-1 gap-1.5">
          {(Object.keys(DIAGRAM_THEMES) as DiagramThemeId[]).map((tid) => {
            const t = DIAGRAM_THEMES[tid];
            const active = doc.settings.theme === tid;
            return (
              <button
                key={tid}
                type="button"
                onClick={() =>
                  onUpdateDoc({ ...doc, settings: { ...doc.settings, theme: tid } }, true)
                }
                className={`flex items-center justify-between px-2.5 py-2 rounded-lg border text-left transition-colors ${
                  active
                    ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/45'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <div>
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    {t.name}
                  </div>
                  <div className="text-[10.5px] text-slate-500 dark:text-slate-400 line-clamp-1">
                    {t.description}
                  </div>
                </div>
                <span
                  className="w-4 h-4 rounded-full border border-slate-300 shrink-0"
                  style={{ backgroundColor: tid === 'blueprint' ? '#173A66' : t.accent }}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Sequence-specific View Controls */}
      {doc.type === 'sequence' && doc.sequence && (
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Sequence Mode
          </div>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#080D16] border border-transparent dark:border-slate-800/80">
            {(['modern', 'classic'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() =>
                  onUpdateDoc(
                    { ...doc, sequence: { ...doc.sequence!, viewMode: mode } },
                    true
                  )
                }
                className={`py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                  doc.sequence!.viewMode === mode
                    ? 'bg-white dark:bg-[#141F32] text-teal-800 dark:text-teal-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
          <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <span>Auto Activation Bars</span>
            <input
              type="checkbox"
              checked={doc.sequence.autoActivation}
              onChange={(e) =>
                onUpdateDoc(
                  { ...doc, sequence: { ...doc.sequence!, autoActivation: e.target.checked } },
                  true
                )
              }
              className="rounded border-slate-300 dark:border-slate-700 accent-teal-600 text-teal-600 focus:ring-teal-500"
            />
          </label>
        </div>
      )}

      {/* Floor Plan Levels, Scanner, Units & Visibility */}
      {doc.type === 'floorplan' && doc.floorplan && (() => {
        const normFp = ensureFloorLevels(doc.floorplan);
        const orderedLevels = normFp.levels!;
        const activeLvl =
          orderedLevels.find((l) => l.id === normFp.activeLevelId) ?? orderedLevels[0];
        // Display top-down (highest floor on top, ground/basement at bottom)
        const displayLevels = [...orderedLevels].reverse();

        return (
        <>
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <Building2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              <span>Building Levels ({orderedLevels.length})</span>
            </div>
            {!readOnly && (
              <button
                type="button"
                onClick={() => {
                  onUpdateDoc(
                    {
                      ...doc,
                      floorplan: addFloorLevel(doc.floorplan!, {
                        position: 'above',
                        copyMode: 'exterior',
                      }),
                    },
                    true
                  );
                  onClearFloorSelection?.();
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-[10px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/60"
              >
                <Plus className="w-3 h-3" />
                <span>Add Level</span>
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            {displayLevels.map((lvl) => {
              const isActive = lvl.id === activeLvl.id;
              return (
                <div
                  key={lvl.id}
                  onClick={() => {
                    if (!isActive) {
                      onUpdateDoc(
                        { ...doc, floorplan: switchFloorLevel(doc.floorplan!, lvl.id) },
                        false
                      );
                      onClearFloorSelection?.();
                    }
                  }}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-teal-50/80 dark:bg-teal-950/45 border-teal-300 dark:border-teal-700'
                      : 'bg-slate-50/70 dark:bg-[#080D16] border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <span
                    className={`inline-flex items-center justify-center w-5 h-5 rounded text-[10px] font-mono font-bold shrink-0 ${
                      isActive
                        ? 'bg-teal-700 text-white'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    L{lvl.order + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {lvl.name}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                      {lvl.rooms.length} rm · {lvl.walls.length} walls · +{formatLength(lvl.elevation, normFp.unit)}
                    </div>
                  </div>
                  {!readOnly && orderedLevels.length > 1 && (
                    <div
                      className="flex items-center gap-0.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={lvl.order === orderedLevels.length - 1}
                        onClick={() =>
                          onUpdateDoc(
                            {
                              ...doc,
                              floorplan: moveFloorLevelOrder(doc.floorplan!, lvl.id, 'up'),
                            },
                            true
                          )
                        }
                        className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-25"
                        title="Move story higher"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={lvl.order === 0}
                        onClick={() =>
                          onUpdateDoc(
                            {
                              ...doc,
                              floorplan: moveFloorLevelOrder(doc.floorplan!, lvl.id, 'down'),
                            },
                            true
                          )
                        }
                        className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-25"
                        title="Move story lower"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateDoc(
                            {
                              ...doc,
                              floorplan: deleteFloorLevel(doc.floorplan!, lvl.id),
                            },
                            true
                          );
                          onClearFloorSelection?.();
                        }}
                        className="p-1 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                        title="Delete level"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Active Level Name & Quick Duplicate */}
          <div className="flex items-end gap-1.5">
            <label className="block flex-1 min-w-0">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Active Level Name
              </span>
              <input
                type="text"
                value={activeLvl.name}
                disabled={readOnly}
                onChange={(e) =>
                  onUpdateDoc(
                    {
                      ...doc,
                      floorplan: renameFloorLevel(doc.floorplan!, activeLvl.id, e.target.value),
                    },
                    false
                  )
                }
                className="mt-1 w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none text-slate-900 dark:text-slate-100"
              />
            </label>
            {!readOnly && (
              <button
                type="button"
                onClick={() => {
                  onUpdateDoc(
                    {
                      ...doc,
                      floorplan: addFloorLevel(doc.floorplan!, {
                        name: `${activeLvl.name} Copy`,
                        position: 'above',
                        copyMode: 'duplicate',
                      }),
                    },
                    true
                  );
                  onClearFloorSelection?.();
                }}
                title="Duplicate active level above"
                className="p-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080D16] text-slate-600 dark:text-slate-300 hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-300"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* 3D Scope Selector when multi-level */}
          {orderedLevels.length > 1 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                3D Structure Scope
              </div>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#080D16] border border-slate-200/80 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateDoc(
                      { ...doc, floorplan: { ...doc.floorplan!, view3dScope: 'active' } },
                      false
                    )
                  }
                  className={`flex items-center justify-center gap-1 py-1.5 text-[11px] font-semibold rounded-md transition-colors ${
                    (normFp.view3dScope ?? 'active') === 'active'
                      ? 'bg-white dark:bg-[#141F32] text-teal-800 dark:text-teal-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  <span>Active Level</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateDoc(
                      { ...doc, floorplan: { ...doc.floorplan!, view3dScope: 'all' } },
                      false
                    )
                  }
                  className={`flex items-center justify-center gap-1 py-1.5 text-[11px] font-semibold rounded-md transition-colors ${
                    normFp.view3dScope === 'all'
                      ? 'bg-white dark:bg-[#141F32] text-teal-800 dark:text-teal-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Building2 className="w-3 h-3" />
                  <span>All Levels</span>
                </button>
              </div>
            </div>
          )}

          {/* Upload & Scan Floor Plan Trigger */}
          {!readOnly && onOpenFloorScanModal && (
            <button
              type="button"
              onClick={onOpenFloorScanModal}
              className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold transition-colors shadow-xs"
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>Upload &amp; Scan Floor Plan</span>
            </button>
          )}
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Measurement System
          </div>
          <div
            className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#080D16] border border-slate-200/80 dark:border-slate-800"
            role="group"
            aria-label="Measurement System"
          >
            <button
              type="button"
              disabled={readOnly}
              onClick={() => {
                if (!isUSUnit(doc.floorplan!.unit)) {
                  onUpdateDoc(
                    {
                      ...doc,
                      floorplan: { ...doc.floorplan!, unit: 'ft-in' },
                    },
                    true
                  );
                }
              }}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                isUSUnit(doc.floorplan.unit)
                  ? 'bg-white dark:bg-[#141F32] text-teal-800 dark:text-teal-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              US (Imperial)
            </button>
            <button
              type="button"
              disabled={readOnly}
              onClick={() => {
                if (isUSUnit(doc.floorplan!.unit)) {
                  onUpdateDoc(
                    {
                      ...doc,
                      floorplan: { ...doc.floorplan!, unit: 'm' },
                    },
                    true
                  );
                }
              }}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                !isUSUnit(doc.floorplan.unit)
                  ? 'bg-white dark:bg-[#141F32] text-teal-800 dark:text-teal-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Metric
            </button>
          </div>
          <label className="block">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Unit Precision
            </span>
            <select
              value={doc.floorplan.unit}
              disabled={readOnly}
              onChange={(e) =>
                onUpdateDoc(
                  {
                    ...doc,
                    floorplan: { ...doc.floorplan!, unit: e.target.value as MeasurementUnit },
                  },
                  true
                )
              }
              className="mt-1 w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
            >
              {isUSUnit(doc.floorplan.unit) ? (
                <>
                  <option value="ft-in">Feet & Inches (14' 6")</option>
                  <option value="ft">Decimal Feet (14.5 ft)</option>
                </>
              ) : (
                <>
                  <option value="m">Meters (4.42 m)</option>
                  <option value="cm">Centimeters (442 cm)</option>
                  <option value="mm">Millimeters (4420 mm)</option>
                </>
              )}
            </select>
          </label>

          <label className="block pt-1">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
              {orderedLevels.length > 1 ? `${activeLvl.name} Ceiling Height` : 'Default Ceiling Height'} ({getDimensionInputSuffix(doc.floorplan.unit)})
            </span>
            <input
              type="number"
              step={doc.floorplan.unit === 'mm' ? 100 : doc.floorplan.unit === 'cm' ? 10 : 0.1}
              min={1}
              value={metersToInputValue(activeLvl.wallHeight ?? 2.75, doc.floorplan.unit)}
              disabled={readOnly}
              onChange={(e) =>
                onUpdateDoc(
                  {
                    ...doc,
                    floorplan: updateFloorLevelHeight(
                      doc.floorplan!,
                      activeLvl.id,
                      Math.max(
                        1.8,
                        inputValueToMeters(Number(e.target.value), doc.floorplan!.unit)
                      )
                    ),
                  },
                  true
                )
              }
              className="mt-1 w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
            />
          </label>

          <div className="space-y-2 pt-1">
            {(
              [
                ['Show Dimensions', 'showDimensions'],
                ['Show Rooms & Areas', 'showRooms'],
                ['Show Furniture', 'showFurniture'],
              ] as const
            ).map(([label, key]) => (
              <label key={key} className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={doc.floorplan![key]}
                  onChange={(e) =>
                    onUpdateDoc(
                      { ...doc, floorplan: { ...doc.floorplan!, [key]: e.target.checked } },
                      true
                    )
                  }
                  className="rounded border-slate-300 dark:border-slate-700 accent-teal-600 text-teal-600"
                />
              </label>
            ))}
            {orderedLevels.length > 1 && (
              <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <span>Show Level Below Ghost (2D)</span>
                <input
                  type="checkbox"
                  checked={Boolean(normFp.showLevelUnderlay)}
                  onChange={(e) =>
                    onUpdateDoc(
                      {
                        ...doc,
                        floorplan: { ...doc.floorplan!, showLevelUnderlay: e.target.checked },
                      },
                      false
                    )
                  }
                  className="rounded border-slate-300 dark:border-slate-700 accent-teal-600 text-teal-600"
                />
              </label>
            )}
          </div>
        </div>
        </>
        );
      })()}

      {/* Architecture Environment Filter */}
      {doc.type === 'architecture' && (
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Environment View
          </div>
          <select
            value={doc.settings.activeEnvironment ?? 'all'}
            onChange={(e) =>
              onUpdateDoc(
                {
                  ...doc,
                  settings: {
                    ...doc.settings,
                    activeEnvironment: e.target.value as DiagramDocument['settings']['activeEnvironment'],
                  },
                },
                false
              )
            }
            className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 focus:border-teal-500 focus:outline-none"
          >
            <option value="all">All Environments</option>
            <option value="production">Production Only</option>
            <option value="staging">Staging Only</option>
            <option value="dev">Development Only</option>
            <option value="local">Local Only</option>
          </select>
        </div>
      )}

      {/* Auto-Layout Controls (for graph-based editors) */}
      {doc.type !== 'sequence' && doc.type !== 'floorplan' && !readOnly && (
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Auto-Layout
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => onApplyLayout('TB')}
              className="flex flex-col items-center gap-1 py-2 px-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <ArrowDownUp className="w-3.5 h-3.5" />
              <span>Vertical</span>
            </button>
            <button
              type="button"
              onClick={() => onApplyLayout('LR')}
              className="flex flex-col items-center gap-1 py-2 px-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>Horizontal</span>
            </button>
            <button
              type="button"
              onClick={() => onApplyLayout('GRID')}
              className="flex flex-col items-center gap-1 py-2 px-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Grid className="w-3.5 h-3.5" />
              <span>Grid</span>
            </button>
          </div>
        </div>
      )}

      {/* Non-blocking Validation Diagnostics */}
      {issues.length > 0 && (
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Diagram Checks ({issues.length})
          </div>
          <div className="space-y-1.5">
            {issues.slice(0, 6).map((issue) => (
              <button
                key={issue.id}
                type="button"
                onClick={() => issue.objectId && onFocusObject(issue.objectId)}
                className="w-full flex items-start gap-2 p-2 rounded-md bg-slate-50 dark:bg-[#111928] hover:bg-slate-100 dark:hover:bg-[#162134] text-left text-[11px] text-slate-700 dark:text-slate-300 transition-colors"
              >
                {issue.severity === 'warning' ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                ) : (
                  <Info className="w-3.5 h-3.5 text-teal-500 shrink-0 mt-0.5" />
                )}
                <span>{issue.message}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {!readOnly && (
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80">
          <button
            type="button"
            onClick={onSaveAsTemplate}
            className="w-full py-2 px-3 rounded-lg border border-teal-200 dark:border-teal-800/70 bg-teal-50/60 dark:bg-teal-950/35 text-xs font-medium text-teal-800 dark:text-teal-300 hover:bg-teal-100/80 dark:hover:bg-teal-950/60 transition-colors"
          >
            Save Design as Template
          </button>
        </div>
      )}
    </aside>
  );
};
