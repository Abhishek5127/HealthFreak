import React, { useState, useMemo } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { Utensils, CheckCircle2, Minus, Plus } from 'lucide-react-native';
import { MealClarificationData, MealClarificationItem } from '../../../types';
import { MealAnalysisResult, MealType } from '../../../types/meal';
import { Typography } from '../../../theme/typography';
import { GlassCard } from '../../../components/common/GlassCard';
import { IOSControlCenterGlassButton } from '../../../components/common/IOSControlCenterGlassButton';

interface ConfirmedItemSelection {
  name: string;
  quantity: number;
  gramsPerUnit: number;
  unitLabel?: string;
  per100g?: MealClarificationItem['per100g'];
}

interface MealClarificationCardProps {
  messageId: string;
  clarification: MealClarificationData;
  loggedMeal?: MealAnalysisResult;
  onConfirm: (
    messageId: string,
    clarification: MealClarificationData,
    mealCategory: MealType,
    items: ConfirmedItemSelection[]
  ) => Promise<void>;
}

const MEAL_CATEGORIES: Array<{ key: MealType; label: string }> = [
  { key: 'breakfast', label: 'Breakfast' },
  { key: 'lunch', label: 'Lunch' },
  { key: 'dinner', label: 'Dinner' },
  { key: 'snack', label: 'Snack' },
];

export const MealClarificationCard: React.FC<MealClarificationCardProps> = ({
  messageId,
  clarification,
  loggedMeal,
  onConfirm,
}) => {
  const isLogged = clarification.status === 'logged' || Boolean(loggedMeal);
  const [mealCategory, setMealCategory] = useState<MealType>(clarification.mealCategory || 'lunch');
  const [counts, setCounts] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const item of clarification.items) {
      map[item.id] = item.defaultCount || 1;
    }
    return map;
  });
  const [portionGrams, setPortionGrams] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const item of clarification.items) {
      map[item.id] = item.gramsPerUnit || 100;
    }
    return map;
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const liveTotals = useMemo(() => {
    let calories = 0;
    let protein = 0;
    let carbs = 0;
    let fat = 0;

    for (const item of clarification.items) {
      const count = Math.max(0, counts[item.id] ?? item.defaultCount ?? 1);
      const grams = Math.max(10, portionGrams[item.id] ?? item.gramsPerUnit ?? 100);
      const totalGrams = grams * count;
      const f = totalGrams / 100;
      calories += (item.per100g?.calories || 0) * f;
      protein += (item.per100g?.protein || 0) * f;
      carbs += (item.per100g?.carbs || 0) * f;
      fat += (item.per100g?.fat || 0) * f;
    }

    return {
      calories: Math.round(calories),
      protein: Math.round(protein),
      carbs: Math.round(carbs),
      fat: Math.round(fat),
    };
  }, [clarification.items, counts, portionGrams]);

  const handleConfirm = async () => {
    if (isSubmitting || isLogged) return;
    setIsSubmitting(true);
    try {
      const itemsToLog: ConfirmedItemSelection[] = clarification.items
        .map((item) => {
          const count = counts[item.id] ?? item.defaultCount ?? 1;
          const gramsPerUnit = portionGrams[item.id] ?? item.gramsPerUnit ?? 100;
          return {
            name: item.name,
            quantity: count,
            gramsPerUnit,
            unitLabel: item.unitLabel,
            per100g: item.per100g,
          };
        })
        .filter((it) => it.quantity > 0);

      await onConfirm(messageId, clarification, mealCategory, itemsToLog);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <GlassCard
      accentColor="#7AE69E"
      borderRadius={22}
      style={styles.card}
      contentStyle={styles.cardInner}
    >
      <View style={styles.headerRow}>
        <View style={styles.iconBadge}>
          <Utensils size={14} color="#7AE69E" />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.tag}>
            {isLogged ? 'LOGGED TO FOOD DIARY' : 'CONFIRM PORTIONS'}
          </Text>
          <Text style={styles.title} numberOfLines={1}>
            {loggedMeal?.mealName || clarification.title}
          </Text>
        </View>
        <View style={styles.calChip}>
          <Text style={styles.calChipText}>
            {loggedMeal ? loggedMeal.totalNutrition.calories : liveTotals.calories} kcal
          </Text>
        </View>
      </View>

      {isLogged ? (
        <View style={styles.loggedBanner}>
          <CheckCircle2 size={16} color="#7AE69E" />
          <Text style={styles.loggedText}>
            Macros updated:{' '}
            {loggedMeal
              ? `${loggedMeal.totalNutrition.proteinGrams}g P · ${loggedMeal.totalNutrition.carbsGrams}g C · ${loggedMeal.totalNutrition.fatGrams}g F`
              : `${liveTotals.protein}g P · ${liveTotals.carbs}g C · ${liveTotals.fat}g F`}
          </Text>
        </View>
      ) : (
        <>
          {/* Meal Category Pills */}
          <View style={styles.categoryRow}>
            {MEAL_CATEGORIES.map((cat) => {
              const active = mealCategory === cat.key;
              return (
                <Pressable
                  key={cat.key}
                  onPress={() => setMealCategory(cat.key)}
                  style={[styles.categoryPill, active && styles.categoryPillActive]}
                >
                  <Text style={[styles.categoryPillText, active && styles.categoryPillTextActive]}>
                    {cat.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Items needing count or portion adjustment */}
          <View style={styles.itemsList}>
            {clarification.items.map((item) => {
              const currentCount = counts[item.id] ?? item.defaultCount ?? 1;
              const currentGrams = portionGrams[item.id] ?? item.gramsPerUnit ?? 100;
              const itemKcal = Math.round(((item.per100g?.calories || 0) * currentGrams * currentCount) / 100);
              const shortName = item.name.split('/')[0].split('(')[0].trim();

              return (
                <View key={item.id} style={styles.itemRow}>
                  <View style={styles.itemTopRow}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.itemName} numberOfLines={1}>
                        {shortName}
                      </Text>
                      <Text style={styles.itemSub}>
                        {item.needsCount
                          ? `${currentCount} ${item.unitLabel}${currentCount > 1 ? 's' : ''} (~${currentGrams * currentCount}g)`
                          : `~${currentGrams}g`}
                        {' · '}
                        {itemKcal} kcal
                      </Text>
                    </View>

                    {item.needsCount && (
                      <View style={styles.stepper}>
                        <Pressable
                          onPress={() =>
                            setCounts((prev) => ({
                              ...prev,
                              [item.id]: Math.max(1, (prev[item.id] ?? item.defaultCount) - 1),
                            }))
                          }
                          style={styles.stepperBtn}
                          hitSlop={6}
                        >
                          <Minus size={13} color="#CFE7D5" />
                        </Pressable>
                        <Text style={styles.stepperVal}>{currentCount}</Text>
                        <Pressable
                          onPress={() =>
                            setCounts((prev) => ({
                              ...prev,
                              [item.id]: Math.min(12, (prev[item.id] ?? item.defaultCount) + 1),
                            }))
                          }
                          style={styles.stepperBtn}
                          hitSlop={6}
                        >
                          <Plus size={13} color="#CFE7D5" />
                        </Pressable>
                      </View>
                    )}
                  </View>

                  {item.needsCount && item.presetCounts && item.presetCounts.length > 0 && (
                    <View style={styles.presetRow}>
                      {item.presetCounts.map((num) => {
                        const selected = currentCount === num;
                        return (
                          <Pressable
                            key={num}
                            onPress={() => setCounts((prev) => ({ ...prev, [item.id]: num }))}
                            style={[styles.presetBtn, selected && styles.presetBtnSelected]}
                          >
                            <Text style={[styles.presetBtnText, selected && styles.presetBtnTextSelected]}>
                              {num}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}

                  {!item.needsCount && item.portionOptions && item.portionOptions.length > 0 && (
                    <View style={styles.presetRow}>
                      {item.portionOptions.map((opt) => {
                        const selected = Math.abs(currentGrams - opt.grams) <= 5;
                        return (
                          <Pressable
                            key={opt.label}
                            onPress={() =>
                              setPortionGrams((prev) => ({ ...prev, [item.id]: opt.grams }))
                            }
                            style={[styles.portionBtn, selected && styles.presetBtnSelected]}
                          >
                            <Text style={[styles.portionBtnText, selected && styles.presetBtnTextSelected]}>
                              {opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}
                </View>
              );
            })}
          </View>

          {/* Macro preview bar */}
          <View style={styles.macroPreviewRow}>
            <Text style={styles.macroPreviewText}>
              Total: {liveTotals.calories} kcal · {liveTotals.protein}g P · {liveTotals.carbs}g C · {liveTotals.fat}g F
            </Text>
          </View>

          <IOSControlCenterGlassButton
            title={isSubmitting ? 'Logging...' : 'Confirm & Log Meal'}
            variant="frostedEmerald"
            height={46}
            hideRightIndicator
            icon={
              isSubmitting ? (
                <ActivityIndicator size="small" color="#7AE69E" />
              ) : (
                <CheckCircle2 size={15} color="#7AE69E" />
              )
            }
            onPress={handleConfirm}
            style={styles.confirmBtn}
            textStyle={styles.confirmBtnText}
          />
        </>
      )}
    </GlassCard>
  );
};

const styles = StyleSheet.create({
  card: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.24)',
    backgroundColor: 'rgba(13, 22, 16, 0.92)',
  },
  cardInner: {
    padding: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  iconBadge: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: 'rgba(122, 230, 158, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.28)',
  },
  tag: {
    fontSize: 10,
    letterSpacing: 0.7,
    color: '#7AE69E',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  title: {
    fontSize: 15,
    color: '#F4F7F4',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  calChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(122, 230, 158, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.24)',
  },
  calChipText: {
    fontSize: 12,
    color: '#8EF0AF',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  loggedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(122, 230, 158, 0.1)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.2)',
  },
  loggedText: {
    fontSize: 12.5,
    color: '#D8F6E2',
    fontFamily: Typography.fontFamilies.sansMedium,
    flex: 1,
  },
  categoryRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 10,
  },
  categoryPill: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
  },
  categoryPillActive: {
    backgroundColor: 'rgba(122, 230, 158, 0.16)',
    borderColor: 'rgba(122, 230, 158, 0.42)',
  },
  categoryPillText: {
    fontSize: 11,
    color: '#9EB0A3',
    fontFamily: Typography.fontFamilies.sansSemiBold,
  },
  categoryPillTextActive: {
    color: '#8EF0AF',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  itemsList: {
    gap: 8,
  },
  itemRow: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.07)',
  },
  itemTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  itemName: {
    fontSize: 13.5,
    color: '#EDEAE1',
    fontFamily: Typography.fontFamilies.sansSemiBold,
  },
  itemSub: {
    fontSize: 11.5,
    color: '#96AB9C',
    fontFamily: Typography.fontFamilies.sansRegular,
    marginTop: 2,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  stepperBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperVal: {
    fontSize: 13,
    color: '#FFFFFF',
    fontFamily: Typography.fontFamilies.sansBold,
    minWidth: 16,
    textAlign: 'center',
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  presetBtn: {
    minWidth: 36,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
    alignItems: 'center',
  },
  portionBtn: {
    flex: 1,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
    alignItems: 'center',
  },
  presetBtnSelected: {
    backgroundColor: 'rgba(122, 230, 158, 0.22)',
    borderColor: '#7AE69E',
  },
  presetBtnText: {
    fontSize: 12.5,
    color: '#B6C6BA',
    fontFamily: Typography.fontFamilies.sansSemiBold,
  },
  portionBtnText: {
    fontSize: 11.5,
    color: '#B6C6BA',
    fontFamily: Typography.fontFamilies.sansSemiBold,
  },
  presetBtnTextSelected: {
    color: '#FFFFFF',
    fontFamily: Typography.fontFamilies.sansBold,
  },
  macroPreviewRow: {
    marginTop: 10,
    marginBottom: 10,
    alignItems: 'center',
  },
  macroPreviewText: {
    fontSize: 11.5,
    color: '#A7CCB3',
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  confirmBtn: {
    marginTop: 2,
  },
  confirmBtnText: {
    color: '#DDFBE7',
    fontFamily: Typography.fontFamilies.sansBold,
    fontSize: 13.5,
  },
});
