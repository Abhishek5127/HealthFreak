import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ChevronLeft,
  UploadCloud,
  FileCheck,
  Info,
  Sparkles,
  AlertTriangle,
  MessageSquare,
} from 'lucide-react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useApp } from '../../state/AppContext';
import { Colors } from '../../theme/colors';
import { Typography } from '../../theme/typography';
import { Spacing } from '../../theme/spacing';
import { HealthFreakLogo } from '../../components/common/HealthFreakLogo';
import { LabReport } from '../../types';
import { LabReportService } from '../../services/labReportService';

export const LabReportsScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { setActiveModal, setActiveTab, triggerHaptic } = useApp();

  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [processingStep, setProcessingStep] = useState<string>('');
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [savedReports, setSavedReports] = useState<LabReport[]>([]);
  const [analyzedReport, setAnalyzedReport] = useState<LabReport | null>(null);
  const [rejectionError, setRejectionError] = useState<string | null>(null);
  const [rejectionTitle, setRejectionTitle] = useState<string>('Not a Medical Report');
  const [expandedBiomarker, setExpandedBiomarker] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    LabReportService.fetchSavedReports()
      .then((reports) => {
        if (!mounted || reports.length === 0) return;
        setSavedReports(reports);
        setAnalyzedReport(reports[0]);
        const firstFlagged = reports[0].biomarkers?.find(
          (b) => b.status === 'attention' || b.status === 'borderline'
        );
        setExpandedBiomarker(firstFlagged?.id || reports[0].biomarkers?.[0]?.id || null);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const handlePickDocument = async () => {
    try {
      triggerHaptic('selection');
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/*'],
        copyToCacheDirectory: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const file = result.assets[0];
        setSelectedFile(file.name);
        setAnalyzedReport(null);
        setRejectionError(null);
        setIsProcessing(true);
        setProcessingStep('Analyzing the report...');

        try {
          const analysis = await LabReportService.analyzeReport(
            file.uri,
            file.name,
            file.mimeType
          );

          if (!analysis.isMedicalReport || !analysis.report) {
            triggerHaptic('impact');
            setRejectionTitle('Not a Medical Report');
            setRejectionError(
              analysis.rejectionReason ||
                'This file does not appear to be a valid medical or lab report. Please upload a diagnostic report, lab result, or prescription.'
            );
            setAnalyzedReport(null);
          } else {
            triggerHaptic('success');
            const newReport = analysis.report;
            setAnalyzedReport(newReport);
            setSavedReports((prev) => [newReport, ...prev.filter((r) => r.id !== newReport.id)]);
            const firstFlagged = newReport.biomarkers.find(
              (b) => b.status === 'attention' || b.status === 'borderline'
            );
            setExpandedBiomarker(firstFlagged?.id || newReport.biomarkers[0]?.id || null);
          }
        } catch (err: any) {
          triggerHaptic('impact');
          setRejectionTitle('Analysis Failed');
          setRejectionError(
            err?.message || 'Unable to analyze this file. Please check your connection and try again.'
          );
        } finally {
          setIsProcessing(false);
        }
      }
    } catch {
      setRejectionError('Could not open file picker. Please try again.');
      setIsProcessing(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'optimal':
        return { label: 'Optimal', color: '#4E9A6F', bg: 'rgba(78, 154, 111, 0.14)' };
      case 'normal':
        return { label: 'Normal', color: '#C9D9CA', bg: 'rgba(201, 217, 202, 0.12)' };
      case 'borderline':
        return { label: 'Attention', color: '#EAD66F', bg: 'rgba(234, 214, 111, 0.14)' };
      case 'attention':
      default:
        return { label: 'Action Needed', color: '#FF715F', bg: 'rgba(255, 113, 95, 0.14)' };
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: Colors.background }]}>
      {/* Top Header Bar */}
      <View style={[styles.headerRow, { paddingTop: Math.max(insets.top, 14) }]}>
        <Pressable
          style={styles.backButtonCircle}
          onPress={() => setActiveModal(null)}
          hitSlop={10}
        >
          <ChevronLeft size={22} color={Colors.textPrimary} />
        </Pressable>

        <Text style={styles.headerTitle}>Medical &amp; Lab Reports</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.contentContainer,
          { paddingBottom: Math.max(insets.bottom, 24) + 20 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Upload Action Card */}
        <Pressable
          style={styles.uploadCard}
          onPress={handlePickDocument}
        >
          <View style={styles.uploadIconCircle}>
            <UploadCloud size={24} color={Colors.coralCTA} />
          </View>
          <Text style={styles.uploadTitle}>
            {selectedFile ? 'Replace Uploaded Report' : 'Upload Medical or Lab Report'}
          </Text>
          <Text style={styles.uploadSubtitle}>
            Upload PDF or photo — blood tests, scans, prescriptions, or diagnostic reports
          </Text>

          {selectedFile && (
            <View style={styles.selectedFilePill}>
              <FileCheck size={14} color={Colors.success} />
              <Text style={styles.selectedFileText}>{selectedFile}</Text>
            </View>
          )}
        </Pressable>

        {/* Simulated Processing Banner */}
        {isProcessing && (
          <View style={styles.processingCard}>
            <HealthFreakLogo size={22} animated />
            <Text style={styles.processingText}>{processingStep}</Text>
          </View>
        )}

        {/* Non-Medical / Invalid Report Rejection Banner */}
        {!isProcessing && rejectionError && (
          <View style={styles.rejectionCard}>
            <View style={styles.rejectionHeader}>
              <AlertTriangle size={18} color={Colors.coralCTA} />
              <Text style={styles.rejectionTitle}>{rejectionTitle}</Text>
            </View>
            <Text style={styles.rejectionBody}>{rejectionError}</Text>
          </View>
        )}

        {/* Saved Reports History Strip */}
        {savedReports.length > 0 && !isProcessing && (
          <View style={styles.savedStripContainer}>
            <Text style={styles.savedStripLabel}>Saved Reports ({savedReports.length})</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.savedStripScroll}
            >
              {savedReports.map((item) => {
                const isActive = analyzedReport?.id === item.id;
                return (
                  <Pressable
                    key={item.id}
                    style={[styles.savedChip, isActive && styles.savedChipActive]}
                    onPress={() => {
                      setAnalyzedReport(item);
                      setRejectionError(null);
                      setExpandedBiomarker(item.biomarkers?.[0]?.id || null);
                    }}
                  >
                    <Text style={[styles.savedChipTitle, isActive && styles.savedChipTitleActive]} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={styles.savedChipDate} numberOfLines={1}>{item.date}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* AI Health Coach Synthesis Summary */}
        {analyzedReport && !isProcessing && !rejectionError && (
          <>
            <View style={styles.coachSummaryCard}>
              <View style={styles.coachSummaryHeader}>
                <Sparkles size={18} color={Colors.softYellow} />
                <Text style={styles.coachSummaryTag}>
                  HealthFreak AI Analysis • {analyzedReport.labName}
                </Text>
              </View>
              <Text style={styles.coachSummaryTitle}>
                {analyzedReport.title}
              </Text>
              {analyzedReport.summary ? (
                <Text style={[styles.coachSummaryBody, { marginBottom: 10, color: Colors.textPrimary }]}>
                  {analyzedReport.summary}
                </Text>
              ) : null}

              <View style={styles.precautionsBox}>
                <Text style={styles.precautionsLabel}>Precautions &amp; Next Steps</Text>
                <Text style={styles.coachSummaryBody}>
                  {analyzedReport.coachRecommendation}
                </Text>
              </View>

              {/* Status Overview Counts */}
              {analyzedReport.biomarkers.length > 0 && (
                <View style={styles.statusSummaryRow}>
                  <View style={[styles.statusSummaryChip, { backgroundColor: 'rgba(78, 154, 111, 0.14)' }]}>
                    <Text style={[styles.statusSummaryText, { color: '#4E9A6F' }]}>
                      {analyzedReport.biomarkers.filter((b) => b.status === 'optimal' || b.status === 'normal').length} Normal / Optimal
                    </Text>
                  </View>
                  <View style={[styles.statusSummaryChip, { backgroundColor: 'rgba(255, 113, 95, 0.14)' }]}>
                    <Text style={[styles.statusSummaryText, { color: '#FF715F' }]}>
                      {analyzedReport.biomarkers.filter((b) => b.status === 'attention' || b.status === 'borderline').length} Needs Attention
                    </Text>
                  </View>
                </View>
              )}

              <Pressable
                style={styles.askCoachBtn}
                onPress={() => {
                  triggerHaptic('selection');
                  setActiveModal(null);
                  setActiveTab('coach');
                }}
              >
                <MessageSquare size={15} color="#0E1610" />
                <Text style={styles.askCoachBtnText}>Ask Coach About This Report</Text>
              </Pressable>
            </View>

            {/* Biomarkers Section */}
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Tracked Findings ({analyzedReport.biomarkers.length})</Text>
              <Text style={styles.sectionDate}>{analyzedReport.date}</Text>
            </View>

            {analyzedReport.biomarkers.map((bio) => {
              const badge = getStatusBadge(bio.status);
              const isExpanded = expandedBiomarker === bio.id;

              return (
                <Pressable
                  key={bio.id}
                  style={[
                    styles.biomarkerCard,
                    isExpanded && styles.biomarkerCardExpanded,
                  ]}
                  onPress={() => setExpandedBiomarker(isExpanded ? null : bio.id)}
                >
                  <View style={styles.biomarkerTopRow}>
                    <View style={styles.biomarkerNameCol}>
                      <Text style={styles.biomarkerName}>{bio.name}</Text>
                      <Text style={styles.biomarkerCategory}>{bio.category}</Text>
                    </View>

                    <View style={styles.biomarkerValueCol}>
                      <Text style={styles.biomarkerValue}>
                        {bio.value} <Text style={styles.biomarkerUnit}>{bio.unit}</Text>
                      </Text>
                      <View style={[styles.statusBadge, { backgroundColor: badge.bg }]}>
                        <Text style={[styles.statusBadgeText, { color: badge.color }]}>
                          {badge.label}
                        </Text>
                      </View>
                    </View>
                  </View>

                  {/* Reference Range Bar */}
                  <View style={styles.rangeRow}>
                    <Text style={styles.rangeLabel}>Normal reference: {bio.referenceRange}</Text>
                  </View>

                  {/* Expanded AI Insight */}
                  {isExpanded && (
                    <View style={styles.insightBox}>
                      <View style={styles.insightHeader}>
                        <Info size={14} color={Colors.lightSage} />
                        <Text style={styles.insightHeaderTitle}>Clinical Significance</Text>
                      </View>
                      <Text style={styles.insightText}>{bio.insight}</Text>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#202621',
  },
  backButtonCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#1E2320',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#2A302B',
  },
  headerTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.base,
    fontFamily: Typography.fontFamilies.serif,
  },
  scrollView: {
    flex: 1,
  },
  contentContainer: {
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  uploadCard: {
    backgroundColor: '#1E2320',
    borderRadius: Spacing.borderRadius.xl,
    padding: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#37463B',
    marginBottom: 20,
  },
  uploadIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(255, 113, 95, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  uploadTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.base,
    fontFamily: Typography.fontFamilies.sansBold,
    marginBottom: 4,
  },
  uploadSubtitle: {
    color: Colors.textMuted,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansRegular,
    textAlign: 'center',
    maxWidth: 280,
    lineHeight: 16,
  },
  selectedFilePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#263129',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Spacing.borderRadius.round,
    marginTop: 12,
  },
  selectedFileText: {
    color: Colors.lightSage,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  processingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#1E2320',
    borderRadius: Spacing.borderRadius.md,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#2F3C32',
  },
  processingText: {
    color: Colors.lightSage,
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  coachSummaryCard: {
    backgroundColor: '#1E2320',
    borderRadius: Spacing.borderRadius.xl,
    padding: 18,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#2D3D32',
  },
  coachSummaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  coachSummaryTag: {
    color: Colors.softYellow,
    fontSize: Typography.fontSizes.xs - 1,
    fontFamily: Typography.fontFamilies.sansBold,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  coachSummaryTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.md,
    fontFamily: Typography.fontFamilies.serif,
    marginBottom: 8,
  },
  coachSummaryBody: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansRegular,
    lineHeight: 19,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.base,
    fontFamily: Typography.fontFamilies.serif,
  },
  sectionDate: {
    color: Colors.textMuted,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansRegular,
  },
  biomarkerCard: {
    backgroundColor: '#1E2320',
    borderRadius: Spacing.borderRadius.lg,
    padding: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#262D28',
  },
  biomarkerCardExpanded: {
    borderColor: '#394B3D',
  },
  biomarkerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  biomarkerNameCol: {
    flex: 1,
    marginRight: 10,
  },
  biomarkerName: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.sm + 1,
    fontFamily: Typography.fontFamilies.sansSemiBold,
  },
  biomarkerCategory: {
    color: Colors.textMuted,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansRegular,
    marginTop: 2,
  },
  biomarkerValueCol: {
    alignItems: 'flex-end',
  },
  biomarkerValue: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.md,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  biomarkerUnit: {
    color: Colors.textMuted,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansMedium,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Spacing.borderRadius.round,
    marginTop: 4,
  },
  statusBadgeText: {
    fontSize: 10,
    fontFamily: Typography.fontFamilies.sansBold,
    textTransform: 'uppercase',
  },
  rangeRow: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#242B25',
  },
  rangeLabel: {
    color: Colors.textMuted,
    fontSize: Typography.fontSizes.xs - 1,
    fontFamily: Typography.fontFamilies.sansRegular,
  },
  insightBox: {
    backgroundColor: '#1E2320',
    borderRadius: Spacing.borderRadius.sm,
    padding: 12,
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#263328',
  },
  insightHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  insightHeaderTitle: {
    color: Colors.lightSage,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  insightText: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansRegular,
    lineHeight: 18,
  },
  rejectionCard: {
    backgroundColor: '#2A1816',
    borderRadius: Spacing.borderRadius.lg,
    padding: 16,
    marginTop: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 113, 95, 0.45)',
  },
  rejectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  rejectionTitle: {
    color: Colors.coralCTA,
    fontSize: Typography.fontSizes.sm + 1,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  rejectionBody: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs + 1,
    fontFamily: Typography.fontFamilies.sansRegular,
    lineHeight: 19,
  },
  savedStripContainer: {
    marginTop: 14,
  },
  savedStripLabel: {
    color: Colors.textSecondary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansBold,
    marginBottom: 8,
  },
  savedStripScroll: {
    gap: 8,
    paddingRight: 16,
  },
  savedChip: {
    backgroundColor: '#1E2320',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#2A302B',
    maxWidth: 180,
  },
  savedChipActive: {
    backgroundColor: '#21362A',
    borderColor: '#4AB87A',
  },
  savedChipTitle: {
    color: Colors.textPrimary,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansSemiBold,
  },
  savedChipTitleActive: {
    color: '#7AE69E',
  },
  savedChipDate: {
    color: Colors.textMuted,
    fontSize: 10,
    marginTop: 2,
  },
  precautionsBox: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#2B362D',
    marginBottom: 12,
  },
  precautionsLabel: {
    color: Colors.lightSage,
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansBold,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  statusSummaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  statusSummaryChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  statusSummaryText: {
    fontSize: Typography.fontSizes.xs,
    fontFamily: Typography.fontFamilies.sansBold,
  },
  askCoachBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#7AE69E',
    borderRadius: 14,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  askCoachBtnText: {
    color: '#0E1610',
    fontSize: Typography.fontSizes.sm,
    fontFamily: Typography.fontFamilies.sansBold,
  },
});

