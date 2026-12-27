import React, { useMemo } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { Check, Plus, RotateCcw, Sparkles, X } from 'lucide-react-native';
import { Typography } from '../../theme/typography';
import {
  ROUTINE_CARD_CATALOG,
  ROUTINE_CATEGORY_ORDER,
  RoutineCardCatalogItem,
  RoutineCardKind,
} from './routineCatalog';

/* -------------------------------------------------------------------------- */
/* Ambitious Bespoke SVG Icons for Edit Mode                                  */
/* -------------------------------------------------------------------------- */

export const HeaderEditButton: React.FC<{
  isEditMode: boolean;
  onPress: () => void;
}> = ({ isEditMode, onPress }) => {
  if (isEditMode) {
    return (
      <Pressable
        onPress={onPress}
        hitSlop={10}
        accessibilityLabel="Finish editing routine"
        style={({ pressed }) => [
          styles.doneModeBtn,
          pressed && { opacity: 0.85, transform: [{ scale: 0.96 }] },
        ]}
      >
        <Check size={13} color="#FFFFFF" strokeWidth={2.7} />
        <Text style={styles.doneModeBtnText}>Done</Text>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      accessibilityLabel="Customize routine cards"
      style={({ pressed }) => [
        styles.editIconCircleBtn,
        pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
      ]}
    >
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        {/* Precision card frame */}
        <Path
          d="M11 4H6.6C5.16 4 4 5.16 4 6.6V17.4C4 18.84 5.16 20 6.6 20H17.4C18.84 20 20 18.84 20 17.4V13"
          stroke="#111111"
          strokeWidth={2}
          strokeLinecap="round"
        />
        {/* Stylus nib */}
        <Path
          d="M18.6 3.5a2.1 2.1 0 0 1 2.9 2.9L12.7 15.2l-3.9.9.9-3.9 8.9-8.7Z"
          stroke="#111111"
          strokeWidth={1.9}
          strokeLinejoin="round"
        />
        <Circle cx="8.2" cy="8.2" r="1.15" fill="#FF5E1A" />
      </Svg>
    </Pressable>
  );
};

export const FloatingCardLibraryButton: React.FC<{
  availableCount: number;
  onPress: () => void;
}> = ({ availableCount, onPress }) => {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      accessibilityLabel="Browse & add routine cards"
      style={({ pressed }) => [
        styles.libraryDockBtn,
        pressed && { transform: [{ scale: 0.95 }], opacity: 0.9 },
      ]}
    >
      {/* Bespoke Multi-Layered Card Deck SVG Icon with Plus Badge */}
      <View style={styles.libraryIconStage}>
        <Svg width={36} height={32} viewBox="0 0 36 32" fill="none">
          {/* Back tilted left card */}
          <Rect
            x="4"
            y="6"
            width="17"
            height="21"
            rx="4"
            fill="#27272A"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth={1.2}
            transform="rotate(-10 12 16)"
          />
          {/* Front elevated white card */}
          <Rect
            x="11"
            y="4"
            width="18"
            height="22"
            rx="4.2"
            fill="#FFFFFF"
            stroke="#111111"
            strokeWidth={1.3}
            transform="rotate(5 20 15)"
          />
          {/* Mini editorial lines inside front card */}
          <Line
            x1="15"
            y1="10"
            x2="24"
            y2="10.8"
            stroke="#111111"
            strokeWidth={1.5}
            strokeLinecap="round"
          />
          <Line
            x1="14.5"
            y1="14"
            x2="21.5"
            y2="14.6"
            stroke="#71717A"
            strokeWidth={1.3}
            strokeLinecap="round"
          />
          {/* Coral "+" jewel badge */}
          <Circle cx="28" cy="23.5" r="6.2" fill="#FF5E1A" stroke="#111111" strokeWidth={1.4} />
          <Line x1="28" y1="20.8" x2="28" y2="26.2" stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" />
          <Line x1="25.3" y1="23.5" x2="30.7" y2="23.5" stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" />
        </Svg>
      </View>

      <View style={styles.libraryTextCol}>
        <Text style={styles.libraryTitleText}>Cards</Text>
        <Text style={styles.librarySubText}>
          {availableCount > 0 ? `+${availableCount} available` : 'All active'}
        </Text>
      </View>
    </Pressable>
  );
};

/* -------------------------------------------------------------------------- */
/* Category Mini-Glyphs inside Card Library Preview                           */
/* -------------------------------------------------------------------------- */

const CatalogGlyph: React.FC<{
  category: RoutineCardCatalogItem['category'];
  accent: string;
}> = ({ category, accent }) => {
  if (category === 'weight') {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Path
          d="M4 16L9 11L13 14L20 7"
          stroke={accent}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Circle cx="20" cy="7" r="2.2" fill={accent} />
      </Svg>
    );
  }
  if (category === 'metabolic') {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Path
          d="M13 2L4.5 13H11.5L10.5 22L19.5 11H12.5L13 2Z"
          stroke={accent}
          strokeWidth={2}
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  if (category === 'gut') {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Path
          d="M4 12C6 7 10 7 12 12C14 17 18 17 20 12"
          stroke={accent}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
        <Circle cx="12" cy="12" r="2" fill={accent} />
      </Svg>
    );
  }
  if (category === 'pcos') {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Circle cx="12" cy="12" r="7.5" stroke={accent} strokeWidth={1.8} strokeDasharray="3 3" />
        <Circle cx="12" cy="12" r="2.8" fill={accent} />
      </Svg>
    );
  }
  if (category === 'skincare') {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Circle cx="12" cy="12" r="4.5" stroke={accent} strokeWidth={2} />
        <Line x1="12" y1="3" x2="12" y2="5.5" stroke={accent} strokeWidth={2} strokeLinecap="round" />
        <Line x1="12" y1="18.5" x2="12" y2="21" stroke={accent} strokeWidth={2} strokeLinecap="round" />
        <Line x1="3" y1="12" x2="5.5" y2="12" stroke={accent} strokeWidth={2} strokeLinecap="round" />
        <Line x1="18.5" y1="12" x2="21" y2="12" stroke={accent} strokeWidth={2} strokeLinecap="round" />
      </Svg>
    );
  }
  if (category === 'hair') {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Path
          d="M12 3C12 3 6.5 9.6 6.5 14a5.5 5.5 0 0 0 11 0C17.5 9.6 12 3 12 3Z"
          stroke={accent}
          strokeWidth={2}
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Rect x="4" y="4" width="16" height="16" rx="4.5" stroke={accent} strokeWidth={2} />
      <Circle cx="12" cy="12" r="2.6" fill={accent} />
    </Svg>
  );
};

/* -------------------------------------------------------------------------- */
/* Add / Restore Removed & Unadded Cards Drawer Modal                         */
/* -------------------------------------------------------------------------- */

interface RoutineCardLibraryModalProps {
  visible: boolean;
  activeKinds: RoutineCardKind[];
  recommendedKinds: RoutineCardKind[];
  onAddCard: (kind: RoutineCardKind) => void;
  onAddAllCards: () => void;
  onResetGoalDefaults: () => void;
  onClose: () => void;
}

export const RoutineCardLibraryModal: React.FC<RoutineCardLibraryModalProps> = ({
  visible,
  activeKinds,
  recommendedKinds,
  onAddCard,
  onAddAllCards,
  onResetGoalDefaults,
  onClose,
}) => {
  const insets = useSafeAreaInsets();

  const missingItems = useMemo(() => {
    const activeSet = new Set(activeKinds);
    return ROUTINE_CARD_CATALOG.filter((item) => !activeSet.has(item.kind));
  }, [activeKinds]);

  const missingRecommended = useMemo(() => {
    const recSet = new Set(recommendedKinds);
    return missingItems.filter((item) => recSet.has(item.kind));
  }, [missingItems, recommendedKinds]);

  const groupedMissing = useMemo(() => {
    const recSet = new Set(recommendedKinds);
    return ROUTINE_CATEGORY_ORDER.map((cat) => ({
      ...cat,
      items: missingItems.filter(
        (item) => item.category === cat.key && !recSet.has(item.kind)
      ),
    })).filter((g) => g.items.length > 0);
  }, [missingItems, recommendedKinds]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

        <View
          style={[
            styles.modalSheet,
            { paddingBottom: Math.max(insets.bottom, 18) },
          ]}
        >
          <View style={styles.sheetHandle} />

          <View style={styles.sheetHeaderRow}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.sheetTitle}>Add Routine Cards</Text>
              <Text style={styles.sheetSubtitle} numberOfLines={1}>
                {missingItems.length > 0
                  ? `${missingItems.length} cards not yet in your routine`
                  : 'All 24 cards are currently in your routine'}
              </Text>
            </View>

            <Pressable
              onPress={onClose}
              hitSlop={10}
              style={styles.sheetCloseCircle}
            >
              <X size={16} color="#111111" strokeWidth={2.5} />
            </Pressable>
          </View>

          <View style={styles.sheetToolbarRow}>
            <Pressable
              onPress={onResetGoalDefaults}
              style={({ pressed }) => [
                styles.toolbarPillBtn,
                pressed && { opacity: 0.78 },
              ]}
            >
              <RotateCcw size={12} color="#111111" strokeWidth={2.3} />
              <Text style={styles.toolbarPillText}>Match My Goal</Text>
            </Pressable>

            {missingItems.length > 0 ? (
              <Pressable
                onPress={onAddAllCards}
                style={({ pressed }) => [
                  styles.toolbarPillDarkBtn,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Plus size={12} color="#FFFFFF" strokeWidth={2.5} />
                <Text style={styles.toolbarPillDarkText}>
                  Add All ({missingItems.length})
                </Text>
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.sheetScrollContent}
          >
            {missingItems.length === 0 ? (
              <View style={styles.emptyLibraryBox}>
                <Sparkles size={22} color="#FF5E1A" />
                <Text style={styles.emptyLibraryTitle}>Every Card Added</Text>
                <Text style={styles.emptyLibrarySub}>
                  Tap × on any card in Edit Mode to remove cards you don&apos;t need right now.
                </Text>
              </View>
            ) : null}

            {missingRecommended.length > 0 ? (
              <View style={styles.categoryGroupBlock}>
                <Text style={styles.categoryHeading}>Recommended for Your Goal</Text>
                {missingRecommended.map((item) => (
                  <CatalogRowCard
                    key={item.kind}
                    item={item}
                    onAdd={() => onAddCard(item.kind)}
                  />
                ))}
              </View>
            ) : null}

            {groupedMissing.map((group) => (
              <View key={group.key} style={styles.categoryGroupBlock}>
                <Text style={styles.categoryHeading}>{group.label}</Text>
                {group.items.map((item) => (
                  <CatalogRowCard
                    key={item.kind}
                    item={item}
                    onAdd={() => onAddCard(item.kind)}
                  />
                ))}
              </View>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const CatalogRowCard: React.FC<{
  item: RoutineCardCatalogItem;
  onAdd: () => void;
}> = ({ item, onAdd }) => {
  return (
    <View style={styles.catalogRow}>
      {/* Miniature Card Preview Swatch */}
      <View
        style={[
          styles.miniPreviewSwatch,
          {
            backgroundColor: item.previewBg,
            borderColor: item.previewBorder || 'rgba(0,0,0,0.08)',
            borderWidth: item.previewBorder ? 1.5 : 1,
          },
        ]}
      >
        <CatalogGlyph category={item.category} accent={item.previewAccent} />
      </View>

      <View style={styles.catalogInfoCol}>
        <Text style={styles.catalogCardTitle} numberOfLines={1}>
          {item.title}
        </Text>
        <Text style={styles.catalogCardSub} numberOfLines={2}>
          {item.subtitle}
        </Text>
      </View>

      <Pressable
        onPress={onAdd}
        style={({ pressed }) => [
          styles.catalogAddBtn,
          pressed && { opacity: 0.85, transform: [{ scale: 0.95 }] },
        ]}
      >
        <Plus size={13} color="#FFFFFF" strokeWidth={2.7} />
        <Text style={styles.catalogAddBtnText}>Add</Text>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  editIconCircleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneModeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#111111',
    paddingHorizontal: 13,
  },
  doneModeBtnText: {
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 12,
    color: '#FFFFFF',
  },

  // Bottom Edit Dock Card Library Button
  libraryDockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#111111',
    borderRadius: 999,
    paddingLeft: 12,
    paddingRight: 16,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 9,
  },
  libraryIconStage: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  libraryTextCol: {
    justifyContent: 'center',
  },
  libraryTitleText: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 20,
    lineHeight: 22,
    color: '#FFFFFF',
  },
  librarySubText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 10,
    color: '#FF8A54',
    marginTop: 0.5,
  },

  // Card Library Modal Sheet
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: 20,
    paddingTop: 10,
    maxHeight: '82%',
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D4D4D8',
    alignSelf: 'center',
    marginBottom: 12,
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  sheetTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 29,
    lineHeight: 32,
    color: '#111111',
  },
  sheetSubtitle: {
    fontFamily: Typography.fontFamilies.sansMedium,
    fontSize: 12,
    color: '#71717A',
    marginTop: 2,
  },
  sheetCloseCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F4F4F5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetToolbarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    marginBottom: 10,
  },
  toolbarPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F4F4F5',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  toolbarPillText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#111111',
  },
  toolbarPillDarkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#111111',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  toolbarPillDarkText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#FFFFFF',
  },
  sheetScrollContent: {
    paddingBottom: 18,
    gap: 14,
  },
  emptyLibraryBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 28,
    gap: 6,
  },
  emptyLibraryTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 24,
    color: '#111111',
  },
  emptyLibrarySub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 12.5,
    color: '#71717A',
    textAlign: 'center',
    maxWidth: 260,
  },
  categoryGroupBlock: {
    gap: 8,
  },
  categoryHeading: {
    fontFamily: Typography.fontFamilies.instrumentSerifItalic,
    fontSize: 17,
    color: '#52525B',
    marginTop: 2,
  },
  catalogRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FAFAFA',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E4E4E7',
    paddingHorizontal: 11,
    paddingVertical: 10,
    gap: 11,
  },
  miniPreviewSwatch: {
    width: 44,
    height: 44,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  catalogInfoCol: {
    flex: 1,
    minWidth: 0,
  },
  catalogCardTitle: {
    fontFamily: Typography.fontFamilies.instrumentSerif,
    fontSize: 20,
    lineHeight: 22,
    color: '#111111',
  },
  catalogCardSub: {
    fontFamily: Typography.fontFamilies.sansRegular,
    fontSize: 11.5,
    lineHeight: 15,
    color: '#71717A',
    marginTop: 1,
  },
  catalogAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#111111',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    flexShrink: 0,
  },
  catalogAddBtnText: {
    fontFamily: Typography.fontFamilies.sansSemiBold,
    fontSize: 11.5,
    color: '#FFFFFF',
  },
});
