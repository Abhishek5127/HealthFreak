import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { CheckCircle2, MapPin, Play, Shield, Sparkles } from 'lucide-react-native';
import { Typography } from '../../../theme/typography';
import type { NearbyCourseItem } from '../runningCoursesApi';
import type { RunningCourseTier } from '../courseClassifier';

export type LengthFilterId = 'all' | 'short' | 'medium' | 'long';

interface CourseFinderSheetProps {
  courses: NearbyCourseItem[];
  selectedCourseId: string | null;
  loading: boolean;
  lengthFilter: LengthFilterId;
  onChangeLengthFilter: (filter: LengthFilterId) => void;
  onSelectCourse: (course: NearbyCourseItem) => void;
  onRunSelected: (course?: NearbyCourseItem) => void;
  helpImproveRoutes: boolean;
  onToggleHelpImproveRoutes: (next: boolean) => void;
  isAdmin: boolean;
  onOpenAdminEditor: () => void;
}

const TIER_META: Record<
  RunningCourseTier,
  { label: string; bg: string; border: string; text: string }
> = {
  track: {
    label: 'Track',
    bg: 'rgba(143, 193, 255, 0.16)',
    border: 'rgba(143, 193, 255, 0.45)',
    text: '#A5CEFF',
  },
  park: {
    label: 'Park',
    bg: 'rgba(122, 230, 158, 0.14)',
    border: 'rgba(122, 230, 158, 0.42)',
    text: '#7AE69E',
  },
  route: {
    label: 'Route',
    bg: 'rgba(56, 189, 248, 0.15)',
    border: 'rgba(56, 189, 248, 0.42)',
    text: '#7DD3FC',
  },
  popular: {
    label: 'Popular',
    bg: 'rgba(250, 204, 21, 0.15)',
    border: 'rgba(250, 204, 21, 0.45)',
    text: '#FDE047',
  },
  verified: {
    label: 'Verified',
    bg: 'rgba(255, 113, 95, 0.18)',
    border: 'rgba(255, 113, 95, 0.48)',
    text: '#FF988A',
  },
};

const LENGTH_FILTERS: { id: LengthFilterId; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'short', label: '< 2 km' },
  { id: 'medium', label: '2–5 km' },
  { id: 'long', label: '5+ km' },
];

function formatLength(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

function formatDistanceAway(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return 'Here';
  if (meters < 1000) return `${Math.round(meters)} m away`;
  return `${(meters / 1000).toFixed(1)} km away`;
}

export const CourseFinderSheet: React.FC<CourseFinderSheetProps> = ({
  courses,
  selectedCourseId,
  loading,
  lengthFilter,
  onChangeLengthFilter,
  onSelectCourse,
  onRunSelected,
  helpImproveRoutes,
  onToggleHelpImproveRoutes,
  isAdmin,
  onOpenAdminEditor,
}) => {
  const selected = courses.find((c) => c.id === selectedCourseId) || null;

  return (
    <View style={styles.sheetWrap}>
      {/* Length Filter Row + Admin trigger */}
      <View style={styles.filterHeaderRow}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterChipsRow}
        >
          {LENGTH_FILTERS.map((f) => {
            const active = lengthFilter === f.id;
            return (
              <Pressable
                key={f.id}
                onPress={() => onChangeLengthFilter(f.id)}
                style={[styles.filterChip, active && styles.filterChipActive]}
              >
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {isAdmin ? (
          <Pressable onPress={onOpenAdminEditor} style={styles.adminPillBtn}>
            <Shield size={12} color="#FF988A" />
            <Text style={styles.adminPillText}>Admin</Text>
          </Pressable>
        ) : null}
      </View>

      {/* Nearby Courses List */}
      {loading && courses.length === 0 ? (
        <View style={styles.emptyBox}>
          <ActivityIndicator size="small" color="#8FC1FF" />
          <Text style={styles.emptySubText}>Finding nearby courses…</Text>
        </View>
      ) : courses.length === 0 ? (
        <View style={styles.emptyBox}>
          <MapPin size={18} color="#8FC1FF" />
          <Text style={styles.emptyTitle}>
            No verified running courses here yet. Record a run or suggest one.
          </Text>
        </View>
      ) : (
        <ScrollView
          style={styles.courseListScroll}
          contentContainerStyle={styles.courseListContent}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
        >
          {courses.map((c) => {
            const active = c.id === selectedCourseId;
            const meta = TIER_META[c.tier] || TIER_META.park;
            return (
              <Pressable
                key={c.id}
                onPress={() => onSelectCourse(c)}
                style={[styles.courseRow, active && styles.courseRowActive]}
              >
                <View style={styles.courseRowMain}>
                  <Text style={styles.courseName} numberOfLines={1}>
                    {c.name}
                  </Text>
                  <Text style={styles.courseMetaText} numberOfLines={1}>
                    {formatLength(c.length_m)} · {formatDistanceAway(c.distance_m)}
                    {c.surface ? ` · ${c.surface}` : ''}
                  </Text>
                </View>

                <View
                  style={[
                    styles.tierBadge,
                    { backgroundColor: meta.bg, borderColor: meta.border },
                  ]}
                >
                  <Text style={[styles.tierBadgeText, { color: meta.text }]}>
                    {meta.label}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      {/* Privacy Opt-In Toggle ("Help improve running routes", default OFF) */}
      <View style={styles.optInRow}>
        <View style={styles.optInLabelWrap}>
          <Sparkles size={13} color="#8FC1FF" />
          <Text style={styles.optInLabel} numberOfLines={1}>
            Help improve running routes
          </Text>
        </View>
        <Switch
          value={helpImproveRoutes}
          onValueChange={onToggleHelpImproveRoutes}
          trackColor={{ false: '#2A332E', true: '#3B82F6' }}
          thumbColor={helpImproveRoutes ? '#FFFFFF' : '#9CA3AF'}
        />
      </View>

      {/* Primary CTA: "Run this" (highlighted course) or "Start Free Run" */}
      <Pressable
        onPress={() => onRunSelected(selected || undefined)}
        style={[styles.runBtn, selected && styles.runBtnHighlighted]}
      >
        {selected ? (
          <CheckCircle2 size={15} color="#111311" />
        ) : (
          <Play size={15} color="#111311" fill="#111311" />
        )}
        <Text style={styles.runBtnText} numberOfLines={1}>
          {selected ? `Run this · ${selected.name}` : 'Record a Run'}
        </Text>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  sheetWrap: {
    gap: 10,
  },
  filterHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  filterChipsRow: {
    gap: 6,
    alignItems: 'center',
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#1E2823',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  filterChipActive: {
    backgroundColor: '#8FC1FF',
    borderColor: '#8FC1FF',
  },
  filterChipText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#C7D3CC',
  },
  filterChipTextActive: {
    color: '#0D1611',
  },
  adminPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 113, 95, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 113, 95, 0.4)',
  },
  adminPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11,
    color: '#FF988A',
  },
  courseListScroll: {
    maxHeight: 152,
  },
  courseListContent: {
    gap: 6,
  },
  courseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: '#18211C',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  courseRowActive: {
    backgroundColor: '#222E27',
    borderColor: '#FF5E1A',
  },
  courseRowMain: {
    flex: 1,
    gap: 2,
  },
  courseName: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 13,
    color: '#F4F4F5',
  },
  courseMetaText: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    color: '#9CB0A4',
  },
  tierBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  tierBadgeText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10.5,
  },
  emptyBox: {
    paddingVertical: 14,
    paddingHorizontal: 10,
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#161F1A',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  emptyTitle: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 12.5,
    lineHeight: 18,
    color: '#C7D3CC',
    textAlign: 'center',
  },
  emptySubText: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 12,
    color: '#9CB0A4',
  },
  optInRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.07)',
    paddingTop: 8,
  },
  optInLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  optInLabel: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 12,
    color: '#C7D3CC',
  },
  runBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  runBtnHighlighted: {
    backgroundColor: '#FF715F',
  },
  runBtnText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13.5,
    color: '#111311',
  },
});
