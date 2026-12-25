import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import {
  Utensils,
  Coffee,
  Sun,
  Moon,
  Flame,
  Check,
  ChevronDown,
  ChevronUp,
  Plus,
} from 'lucide-react-native';
import { MealRecommendationData, MealRecommendationItem } from '../../types';
import { GlassCard } from '../common/GlassCard';
import { IOSControlCenterGlassButton } from '../common/IOSControlCenterGlassButton';
import { Typography } from '../../theme/typography';

interface MealRecommendationCardProps {
  recommendation: MealRecommendationData;
  loggedMealIds?: string[];
  onLogMeal: (meal: MealRecommendationItem) => Promise<void> | void;
}

function renderSlotIcon(mealType: string) {
  const t = String(mealType || '').toLowerCase();
  if (t.includes('breakfast') || t.includes('morning')) {
    return <Coffee size={17} color="#7AE69E" />;
  }
  if (t.includes('lunch') || t.includes('midday')) {
    return <Sun size={17} color="#F5C542" />;
  }
  if (t.includes('dinner') || t.includes('night') || t.includes('supper')) {
    return <Moon size={17} color="#9AC5FF" />;
  }
  return <Flame size={17} color="#FF8E72" />;
}

export const MealRecommendationCard: React.FC<MealRecommendationCardProps> = ({
  recommendation,
  loggedMealIds = [],
  onLogMeal,
}) => {
  const [expandedIdx, setExpandedIdx] = useState<number | null>(
    recommendation.meals.length === 1 ? 0 : null
  );
  const [showAll, setShowAll] = useState<boolean>(false);
  const [localLoggedIds, setLocalLoggedIds] = useState<Record<string, boolean>>({});
  const [isLoggingBatch, setIsLoggingBatch] = useState<boolean>(false);

  const meals = recommendation.meals || [];
  if (meals.length === 0) return null;

  const visibleMeals = showAll ? meals : meals.slice(0, 3);
  const isMealLogged = (meal: MealRecommendationItem) =>
    Boolean(localLoggedIds[meal.id] || loggedMealIds.includes(meal.id));

  const allMealsLogged = meals.every((m) => isMealLogged(m));

  const handleLogSingle = async (meal: MealRecommendationItem) => {
    if (isMealLogged(meal)) return;
    setLocalLoggedIds((prev) => ({ ...prev, [meal.id]: true }));
    try {
      await onLogMeal(meal);
    } catch {
      setLocalLoggedIds((prev) => ({ ...prev, [meal.id]: false }));
    }
  };

  const handlePrimaryCta = async () => {
    if (allMealsLogged || isLoggingBatch) return;
    setIsLoggingBatch(true);
    try {
      for (const meal of meals) {
        if (!isMealLogged(meal)) {
          setLocalLoggedIds((prev) => ({ ...prev, [meal.id]: true }));
          await onLogMeal(meal);
        }
      }
    } finally {
      setIsLoggingBatch(false);
    }
  };

  return (
    <GlassCard
      accentColor="#FFFFFF"
      borderRadius={22}
      style={styles.card}
      contentStyle={styles.cardInner}
    >
      {/* Header matching Workout Card visual hierarchy */}
      <View style={styles.header}>
        <View style={styles.iconBadge}>
          <Utensils size={15} color="#7AE69E" />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.tailoredTag}>TAILORED FOR YOU</Text>
          <Text style={styles.title} numberOfLines={1}>
            {recommendation.title}
          </Text>
        </View>
        <View style={styles.calorieChip}>
          <Text style={styles.calorieChipText}>{recommendation.totalCalories} kcal</Text>
        </View>
      </View>

      {/* Summary Meta */}
      <Text style={styles.metaText} numberOfLines={1}>
        {meals.length} {meals.length === 1 ? 'meal' : 'meals'} •{' '}
        {recommendation.totalProteinGrams}g P · {recommendation.totalCarbsGrams}g C ·{' '}
        {recommendation.totalFatGrams}g F
      </Text>

      {recommendation.subtitle ? (
        <View style={styles.reasonBanner}>
          <Text style={styles.reasonBannerText}>{recommendation.subtitle}</Text>
        </View>
      ) : null}

      {/* Meal Item Rows */}
      <View style={styles.mealsList}>
        {visibleMeals.map((meal, idx) => {
          const isExpanded = expandedIdx === idx;
          const logged = isMealLogged(meal);

          return (
            <View key={`${meal.id}_${idx}`} style={styles.mealRowContainer}>
              <Pressable
                style={styles.mealRow}
                onPress={() => setExpandedIdx(isExpanded ? null : idx)}
              >
                <View style={styles.mealSlotBox}>{renderSlotIcon(meal.mealType)}</View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.mealName} numberOfLines={1}>
                    {idx + 1}. {meal.name}
                  </Text>
                  <Text style={styles.mealSubMeta} numberOfLines={1}>
                    {meal.mealType} • {meal.prepTimeMinutes} min · {meal.proteinGrams}g protein
                  </Text>
                </View>

                <View style={styles.rightControls}>
                  <View style={styles.kcalPill}>
                    <Text style={styles.kcalPillText}>{meal.calories} cal</Text>
                  </View>
                  {isExpanded ? (
                    <ChevronUp size={15} color="#8EA294" />
                  ) : (
                    <ChevronDown size={15} color="#8EA294" />
                  )}
                </View>
              </Pressable>

              {isExpanded && (
                <View style={styles.expandedDetails}>
                  <Text style={styles.macroDetailLine}>
                    P {meal.proteinGrams}g · C {meal.carbsGrams}g · F {meal.fatGrams}g · Fiber{' '}
                    {meal.fiberGrams}g
                  </Text>

                  {meal.whyChosen ? (
                    <Text style={styles.whyText}>{meal.whyChosen}</Text>
                  ) : null}

                  {meal.ingredients?.length > 0 && (
                    <Text style={styles.ingredientsText}>
                      Ingredients:{' '}
                      {meal.ingredients
                        .map((i) => `${i.name} (${i.quantity}${i.unit})`)
                        .join(' · ')}
                    </Text>
                  )}

                  {meal.instructions?.length > 0 && (
                    <Text style={styles.instructionsText}>
                      Prep: {meal.instructions.slice(0, 2).join(' ')}
                    </Text>
                  )}

                  {meal.substitutions?.length > 0 && (
                    <Text style={styles.swapText}>Swap: {meal.substitutions[0]}</Text>
                  )}

                  {meals.length > 1 && (
                    <Pressable
                      onPress={() => handleLogSingle(meal)}
                      disabled={logged}
                      style={[styles.rowLogBtn, logged && styles.rowLogBtnDone]}
                    >
                      {logged ? (
                        <>
                          <Check size={12} color="#7AE69E" strokeWidth={3} />
                          <Text style={styles.rowLogTextDone}>Logged to Diary</Text>
                        </>
                      ) : (
                        <>
                          <Plus size={12} color="#FFFFFF" strokeWidth={2.5} />
                          <Text style={styles.rowLogText}>Log This Meal</Text>
                        </>
                      )}
                    </Pressable>
                  )}
                </View>
              )}
            </View>
          );
        })}

        {meals.length > 3 && (
          <Pressable onPress={() => setShowAll((prev) => !prev)}>
            <Text style={styles.moreText}>
              {showAll
                ? 'Show fewer meals'
                : `+${meals.length - 3} more meal${meals.length - 3 === 1 ? '' : 's'} in plan`}
            </Text>
          </Pressable>
        )}
      </View>

      {/* Primary Action Button */}
      <IOSControlCenterGlassButton
        title={
          allMealsLogged
            ? meals.length === 1
              ? 'Added to Food Diary ✓'
              : `All ${meals.length} Meals Added ✓`
            : meals.length === 1
            ? 'Log Meal to Food Diary'
            : `Log All ${meals.length} Meals to Diary`
        }
        variant="frostedEmerald"
        height={48}
        hideRightIndicator
        icon={
          allMealsLogged ? (
            <Check size={14} color="#7AE69E" strokeWidth={3} />
          ) : (
            <Utensils size={14} color="#7AE69E" />
          )
        }
        onPress={handlePrimaryCta}
        style={styles.primaryCtaBtn}
        textStyle={styles.primaryCtaText}
      />
    </GlassCard>
  );
};

const styles = StyleSheet.create({
  card: {
    marginTop: 10,
    backgroundColor: 'rgba(12, 16, 14, 0.88)',
    borderColor: 'rgba(255, 255, 255, 0.24)',
    borderWidth: 1,
    width: '100%',
  },
  cardInner: {
    padding: 13,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 6,
  },
  iconBadge: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: 'rgba(12, 24, 17, 0.90)',
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.34)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tailoredTag: {
    color: '#7AE69E',
    fontSize: 9.5,
    fontFamily: Typography.fontFamilies.sansBold,
    letterSpacing: 0.8,
  },
  title: {
    color: '#FFFFFF',
    fontSize: Typography.fontSizes.sm + 1,
    fontFamily: Typography.fontFamilies.sansBold,
    marginTop: 1,
  },
  calorieChip: {
    backgroundColor: 'rgba(8, 11, 9, 0.85)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  calorieChipText: {
    color: '#E2ECE5',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  metaText: {
    color: '#9DB0A2',
    fontSize: 11.5,
    lineHeight: 16,
    fontFamily: Typography.fontFamilies.sansRegular,
    marginBottom: 8,
  },
  reasonBanner: {
    backgroundColor: 'rgba(122, 230, 158, 0.08)',
    borderLeftWidth: 2.5,
    borderLeftColor: '#7AE69E',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 10,
  },
  reasonBannerText: {
    color: '#D5EBD9',
    fontSize: 11.5,
    lineHeight: 16.5,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  mealsList: {
    gap: 7,
    marginBottom: 12,
  },
  mealRowContainer: {
    backgroundColor: 'rgba(8, 11, 9, 0.78)',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderTopColor: 'rgba(255, 255, 255, 0.16)',
    overflow: 'hidden',
  },
  mealRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 9,
  },
  mealSlotBox: {
    width: 38,
    height: 38,
    borderRadius: 9,
    backgroundColor: '#121814',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mealName: {
    color: '#F4F8F5',
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansSemiBold,
  },
  mealSubMeta: {
    color: '#8EA294',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansRegular,
    marginTop: 1,
    textTransform: 'capitalize',
  },
  rightControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  kcalPill: {
    backgroundColor: 'rgba(10, 22, 15, 0.90)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'rgba(122, 230, 158, 0.34)',
  },
  kcalPillText: {
    color: '#7AE69E',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  expandedDetails: {
    paddingHorizontal: 11,
    paddingBottom: 10,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.07)',
    gap: 4,
  },
  macroDetailLine: {
    color: '#CBE4D2',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  whyText: {
    color: '#9EB3A4',
    fontSize: 11,
    lineHeight: 15,
    fontFamily: Typography.fontFamilies.sansRegular,
  },
  ingredientsText: {
    color: '#8BA092',
    fontSize: 11,
    lineHeight: 15,
    fontFamily: Typography.fontFamilies.sansRegular,
  },
  instructionsText: {
    color: '#B8C9BD',
    fontSize: 11,
    lineHeight: 15,
    fontFamily: Typography.fontFamilies.sansRegular,
  },
  swapText: {
    color: '#7AE69E',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  rowLogBtn: {
    marginTop: 4,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(53, 85, 68, 0.72)',
    borderColor: 'rgba(122, 230, 158, 0.35)',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  rowLogBtnDone: {
    backgroundColor: 'rgba(10, 22, 15, 0.90)',
  },
  rowLogText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  rowLogTextDone: {
    color: '#7AE69E',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  moreText: {
    color: '#93A89A',
    fontSize: 11,
    fontFamily: Typography.fontFamilies.sansMedium,
    textAlign: 'center',
    marginTop: 2,
  },
  primaryCtaBtn: {
    width: '100%',
  },
  primaryCtaText: {
    fontSize: 13.5,
  },
});
