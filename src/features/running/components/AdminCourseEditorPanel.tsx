import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Check, Pencil, Trash2, Undo2, X } from 'lucide-react-native';
import { Typography } from '../../../theme/typography';
import type { CompletedRunRecord, LatLngPoint } from '../runCourses';
import type { CuratedAdminCourseItem } from '../runningCoursesApi';

interface AdminCourseEditorPanelProps {
  drawMode: boolean;
  drawPoints: LatLngPoint[];
  curatedItems: CuratedAdminCourseItem[];
  completedRuns: CompletedRunRecord[];
  busy: boolean;
  onToggleDrawMode: (enabled: boolean) => void;
  onUndoDrawPoint: () => void;
  onClearDrawPoints: () => void;
  onSaveDrawnCourse: (payload: { name: string; surface: string; notes: string }) => void;
  onSaveRunAsCourse: (run: CompletedRunRecord, payload: { name: string; surface: string; notes: string }) => void;
  onApproveCourse: (item: CuratedAdminCourseItem) => void;
  onDeleteCourse: (item: CuratedAdminCourseItem) => void;
  onClose: () => void;
}

const SURFACES = ['Park Loop', 'Track Oval', 'Asphalt', 'Dirt Trail', 'Mixed'];

export const AdminCourseEditorPanel: React.FC<AdminCourseEditorPanelProps> = ({
  drawMode,
  drawPoints,
  curatedItems,
  completedRuns,
  busy,
  onToggleDrawMode,
  onUndoDrawPoint,
  onClearDrawPoints,
  onSaveDrawnCourse,
  onSaveRunAsCourse,
  onApproveCourse,
  onDeleteCourse,
  onClose,
}) => {
  const [name, setName] = useState('');
  const [surface, setSurface] = useState('Park Loop');
  const [notes, setNotes] = useState('');
  const [tab, setTab] = useState<'draw' | 'from_run' | 'queue'>('draw');

  const pendingItems = curatedItems.filter((c) => c.status === 'pending');

  return (
    <View style={styles.panel}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Admin Course Editor</Text>
        <Pressable onPress={onClose} hitSlop={8}>
          <X size={16} color="#9CB0A4" />
        </Pressable>
      </View>

      <View style={styles.tabsRow}>
        <Pressable
          onPress={() => {
            setTab('draw');
            onToggleDrawMode(true);
          }}
          style={[styles.tabBtn, tab === 'draw' && styles.tabBtnActive]}
        >
          <Text style={[styles.tabText, tab === 'draw' && styles.tabTextActive]}>
            Tap Map ({drawPoints.length})
          </Text>
        </Pressable>
        <Pressable
          onPress={() => {
            setTab('from_run');
            onToggleDrawMode(false);
          }}
          style={[styles.tabBtn, tab === 'from_run' && styles.tabBtnActive]}
        >
          <Text style={[styles.tabText, tab === 'from_run' && styles.tabTextActive]}>
            From Run
          </Text>
        </Pressable>
        <Pressable
          onPress={() => {
            setTab('queue');
            onToggleDrawMode(false);
          }}
          style={[styles.tabBtn, tab === 'queue' && styles.tabBtnActive]}
        >
          <Text style={[styles.tabText, tab === 'queue' && styles.tabTextActive]}>
            Queue ({pendingItems.length})
          </Text>
        </Pressable>
      </View>

      {tab === 'draw' ? (
        <View style={styles.formGap}>
          <Text style={styles.hintText}>
            {drawMode
              ? 'Tap points directly on the map above to trace the ground or loop.'
              : 'Enable map tap drawing below.'}
          </Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Course name (e.g. Patel Stadium Loop)"
            placeholderTextColor="#7C8D84"
            style={styles.input}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.surfaceRow}>
            {SURFACES.map((s) => (
              <Pressable
                key={s}
                onPress={() => setSurface(s)}
                style={[styles.surfaceChip, surface === s && styles.surfaceChipActive]}
              >
                <Text style={[styles.surfaceText, surface === s && styles.surfaceTextActive]}>
                  {s}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          <TextInput
            value={notes}
            onChangeText={setNotes}
            placeholder="Surface or timing notes (optional)"
            placeholderTextColor="#7C8D84"
            style={styles.input}
          />
          <View style={styles.actionsRow}>
            <Pressable onPress={onUndoDrawPoint} style={styles.iconBtn}>
              <Undo2 size={14} color="#E4E4E7" />
            </Pressable>
            <Pressable onPress={onClearDrawPoints} style={styles.iconBtn}>
              <Trash2 size={14} color="#FCA5A5" />
            </Pressable>
            <Pressable
              disabled={busy || drawPoints.length < 2 || !name.trim()}
              onPress={() => {
                onSaveDrawnCourse({ name: name.trim(), surface, notes: notes.trim() });
                setName('');
                setNotes('');
              }}
              style={[
                styles.saveBtn,
                (busy || drawPoints.length < 2 || !name.trim()) && styles.disabledBtn,
              ]}
            >
              <Pencil size={13} color="#111311" />
              <Text style={styles.saveBtnText}>Approve & Publish</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {tab === 'from_run' ? (
        <View style={styles.formGap}>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Course name for selected run"
            placeholderTextColor="#7C8D84"
            style={styles.input}
          />
          <ScrollView style={styles.listScroll} contentContainerStyle={styles.formGap} nestedScrollEnabled>
            {completedRuns.slice(0, 6).map((r) => (
              <Pressable
                key={r.id}
                disabled={busy || r.coordinates.length < 2}
                onPress={() =>
                  onSaveRunAsCourse(r, {
                    name: name.trim() || r.courseName,
                    surface,
                    notes: notes.trim(),
                  })
                }
                style={styles.queueRow}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.queueName} numberOfLines={1}>
                    {r.courseName}
                  </Text>
                  <Text style={styles.queueMeta}>
                    {r.distanceKm.toFixed(2)} km · {r.coordinates.length} pts
                  </Text>
                </View>
                <Text style={styles.saveLink}>Save Course</Text>
              </Pressable>
            ))}
            {completedRuns.length === 0 ? (
              <Text style={styles.hintText}>No recorded runs available yet.</Text>
            ) : null}
          </ScrollView>
        </View>
      ) : null}

      {tab === 'queue' ? (
        <ScrollView style={styles.listScroll} contentContainerStyle={styles.formGap} nestedScrollEnabled>
          {curatedItems.map((item) => (
            <View key={item.id} style={styles.queueRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.queueName} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.queueMeta}>
                  {item.status.toUpperCase()} · {Math.round(item.length_m)} m · {item.surface}
                </Text>
              </View>
              {item.status !== 'approved' ? (
                <Pressable
                  disabled={busy}
                  onPress={() => onApproveCourse(item)}
                  style={styles.approveIconBtn}
                >
                  <Check size={14} color="#111311" />
                </Pressable>
              ) : null}
              <Pressable
                disabled={busy}
                onPress={() => onDeleteCourse(item)}
                style={styles.deleteIconBtn}
              >
                <Trash2 size={14} color="#FCA5A5" />
              </Pressable>
            </View>
          ))}
          {curatedItems.length === 0 ? (
            <Text style={styles.hintText}>No pending or curated courses yet.</Text>
          ) : null}
        </ScrollView>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  panel: {
    backgroundColor: 'rgba(13, 22, 17, 0.96)',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 113, 95, 0.35)',
    padding: 13,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13.5,
    color: '#FF988A',
  },
  tabsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#1E2823',
    alignItems: 'center',
  },
  tabBtnActive: {
    backgroundColor: '#FF715F',
  },
  tabText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#C7D3CC',
  },
  tabTextActive: {
    color: '#111311',
  },
  formGap: {
    gap: 7,
  },
  hintText: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    color: '#9CB0A4',
  },
  input: {
    backgroundColor: '#18211C',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12.5,
    color: '#FFFFFF',
  },
  surfaceRow: {
    gap: 6,
  },
  surfaceChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#1E2823',
  },
  surfaceChipActive: {
    backgroundColor: '#7AE69E',
  },
  surfaceText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#C7D3CC',
  },
  surfaceTextActive: {
    color: '#0D1611',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#242925',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#7AE69E',
    borderRadius: 999,
    paddingVertical: 9,
  },
  disabledBtn: {
    opacity: 0.45,
  },
  saveBtnText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 12.5,
    color: '#111311',
  },
  listScroll: {
    maxHeight: 150,
  },
  queueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#18211C',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  queueName: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 12.5,
    color: '#FFFFFF',
  },
  queueMeta: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11,
    color: '#9CB0A4',
  },
  saveLink: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 11.5,
    color: '#7AE69E',
  },
  approveIconBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#7AE69E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteIconBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#2A1B1B',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
