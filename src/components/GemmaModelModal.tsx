// src/components/GemmaModelModal.tsx
import React, { useState, useEffect } from 'react';
import {
    View, Text, StyleSheet, Modal, TouchableOpacity,
    ScrollView, ActivityIndicator, Alert
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../context/ThemeContext';
import {
    ModelId,
    AiModelSpec,
    getAllModelSpecs,
    getActiveModelSpec,
    subscribeAiModels,
    startModelDownload,
    pauseModelDownload,
    deleteModel,
    setActiveModel,
} from '../services/AiModelService';

interface GemmaModelModalProps {
    visible: boolean;
    onClose: () => void;
    onSelectPrompt?: (promptText: string) => void;
    onModelReady?: () => void;
}

export const GemmaModelModal: React.FC<GemmaModelModalProps> = ({
    visible,
    onClose,
    onSelectPrompt,
    onModelReady,
}) => {
    const insets = useSafeAreaInsets();
    const { colors, isDark } = useAppTheme();

    const [models, setModels] = useState<AiModelSpec[]>(getAllModelSpecs());
    const [activeModel, setActiveModelSpec] = useState<AiModelSpec>(getActiveModelSpec());
    const [selectedTabId, setSelectedTabId] = useState<ModelId>(activeModel.id);
    const [isActionPending, setIsActionPending] = useState(false);

    useEffect(() => {
        const unsubscribe = subscribeAiModels((allModels, currentActive) => {
            setModels(allModels);
            setActiveModelSpec(currentActive);
        });
        return unsubscribe;
    }, []);

    const selectedModel = models.find((m) => m.id === selectedTabId) || models[0];

    const handleStartDownload = async (id: ModelId) => {
        setIsActionPending(true);
        try {
            // Kick off background-resumable download
            startModelDownload(id)
                .then((success) => {
                    if (success && onModelReady) onModelReady();
                })
                .catch((e: any) => {
                    console.warn('[GemmaModelModal] Background download error:', e);
                });
        } catch (e: any) {
            Alert.alert('Download Error', e?.message || 'Could not download model.');
        } finally {
            // Release action pending lock so user can close modal or switch tabs while downloading in background
            setIsActionPending(false);
        }
    };

    const handlePauseDownload = async (id: ModelId) => {
        setIsActionPending(true);
        try {
            await pauseModelDownload(id);
        } finally {
            setIsActionPending(false);
        }
    };

    const handleSetActive = async (id: ModelId) => {
        await setActiveModel(id);
    };

    const handleDeleteModel = (model: AiModelSpec) => {
        Alert.alert(
            `Remove ${model.name}`,
            `Are you sure you want to delete this model? This will reclaim ${model.sizeFormatted} of storage.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                        setIsActionPending(true);
                        try {
                            await deleteModel(model.id);
                        } finally {
                            setIsActionPending(false);
                        }
                    },
                },
            ]
        );
    };

    return (
        <Modal
            visible={visible}
            animationType="slide"
            transparent={true}
            onRequestClose={onClose}
        >
            <View style={styles.modalOverlay}>
                <TouchableOpacity
                    style={styles.backdrop}
                    activeOpacity={1}
                    onPress={onClose}
                />
                <View
                    style={[
                        styles.sheetContainer,
                        {
                            backgroundColor: isDark ? '#0f172a' : '#ffffff',
                            paddingBottom: Math.max(insets.bottom + 16, 24),
                        },
                    ]}
                >
                    {/* Sheet Drag Handle */}
                    <View style={styles.handleContainer}>
                        <View style={[styles.handleBar, { backgroundColor: isDark ? '#334155' : '#cbd5e1' }]} />
                    </View>

                    {/* Header */}
                    <View style={[styles.sheetHeader, { borderBottomColor: isDark ? '#1e293b' : '#e2e8f0' }]}>
                        <View style={styles.headerTitleRow}>
                            <View style={[styles.aiIconBadge, { backgroundColor: isDark ? '#312e81' : '#ede9fe' }]}>
                                <MaterialCommunityIcons name="chip" size={20} color="#8b5cf6" />
                            </View>
                            <View style={{ flex: 1 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                    <Text style={[styles.sheetTitle, { color: colors.text }]}>
                                        CleverAI Engine
                                    </Text>
                                    <View style={[styles.badgePill, { backgroundColor: '#10b981' }]}>
                                        <Text style={styles.badgePillText}>OFFLINE</Text>
                                    </View>
                                </View>
                                <Text style={[styles.sheetSubtitle, { color: colors.textSecondary }]}>
                                    CleverCash Proprietary On-Device AI Intelligence
                                </Text>
                            </View>
                        </View>
                        <TouchableOpacity
                            onPress={onClose}
                            style={[styles.closeBtn, { backgroundColor: isDark ? '#1e293b' : '#f1f5f9' }]}
                            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        >
                            <MaterialCommunityIcons name="close" size={20} color={colors.text} />
                        </TouchableOpacity>
                    </View>

                    {/* Model Switcher Tabs */}
                    <View style={styles.tabsContainer}>
                        <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={styles.tabsRow}
                        >
                            {models.map((model) => {
                                const isSelected = model.id === selectedTabId;
                                const isCurrentActive = model.id === activeModel.id && model.status === 'ready';

                                return (
                                    <TouchableOpacity
                                        key={model.id}
                                        activeOpacity={0.75}
                                        onPress={() => setSelectedTabId(model.id)}
                                        style={[
                                            styles.tabItem,
                                            {
                                                backgroundColor: isSelected
                                                    ? isDark ? '#312e81' : '#8b5cf6'
                                                    : isDark ? '#1e293b' : '#f1f5f9',
                                                borderColor: isSelected
                                                    ? '#8b5cf6'
                                                    : isDark ? '#334155' : '#e2e8f0',
                                            },
                                        ]}
                                    >
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                            <MaterialCommunityIcons
                                                name={model.id === 'gemma-4-e2b' ? 'lightning-bolt' : 'brain'}
                                                size={15}
                                                color={isSelected ? '#ffffff' : colors.textSecondary}
                                            />
                                            <Text
                                                style={[
                                                    styles.tabItemText,
                                                    { color: isSelected ? '#ffffff' : colors.text },
                                                ]}
                                            >
                                                {model.name}
                                            </Text>
                                            <View
                                                style={[
                                                    styles.tabSizeBadge,
                                                    {
                                                        backgroundColor: isSelected ? 'rgba(255,255,255,0.2)' : isDark ? '#0f172a' : '#e2e8f0',
                                                    },
                                                ]}
                                            >
                                                <Text
                                                    style={[
                                                        styles.tabSizeBadgeText,
                                                        { color: isSelected ? '#ffffff' : colors.textSecondary },
                                                    ]}
                                                >
                                                    {model.sizeFormatted}
                                                </Text>
                                            </View>
                                            {isCurrentActive && (
                                                <View style={styles.activeDotBadge} />
                                            )}
                                        </View>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                    </View>

                    {/* Model Details Body */}
                    <ScrollView
                        style={{ flex: 1 }}
                        showsVerticalScrollIndicator={false}
                        contentContainerStyle={styles.scrollContent}
                        bounces={false}
                    >
                        {/* Title & Tagline */}
                        <View style={styles.modelHeaderBox}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                <Text style={[styles.modelMainTitle, { color: colors.text }]}>
                                    {selectedModel.name}
                                </Text>
                                <View style={[styles.modelBadgePill, { backgroundColor: selectedModel.badgeBg }]}>
                                    <Text style={[styles.modelBadgePillText, { color: selectedModel.badgeColor }]}>
                                        {selectedModel.badge}
                                    </Text>
                                </View>
                            </View>
                            <Text style={[styles.modelTagline, { color: colors.textSecondary }]}>
                                {selectedModel.tagline}
                            </Text>
                        </View>

                        {/* Specs Grid */}
                        <View style={styles.specsGrid}>
                            <View style={[styles.specGridItem, { backgroundColor: isDark ? '#1e293b' : '#f8fafc', borderColor: isDark ? '#334155' : '#e2e8f0' }]}>
                                <Text style={[styles.specGridLabel, { color: colors.textMuted }]}>PRECISION</Text>
                                <Text style={[styles.specGridVal, { color: colors.text }]}>{selectedModel.precision}</Text>
                            </View>
                            <View style={[styles.specGridItem, { backgroundColor: isDark ? '#1e293b' : '#f8fafc', borderColor: isDark ? '#334155' : '#e2e8f0' }]}>
                                <Text style={[styles.specGridLabel, { color: colors.textMuted }]}>PARAMETERS</Text>
                                <Text style={[styles.specGridVal, { color: colors.text }]}>{selectedModel.parameters}</Text>
                            </View>
                            <View style={[styles.specGridItem, { backgroundColor: isDark ? '#1e293b' : '#f8fafc', borderColor: isDark ? '#334155' : '#e2e8f0' }]}>
                                <Text style={[styles.specGridLabel, { color: colors.textMuted }]}>RAM FOOTPRINT</Text>
                                <Text style={[styles.specGridVal, { color: colors.text }]}>{selectedModel.ramRequired}</Text>
                            </View>
                            <View style={[styles.specGridItem, { backgroundColor: isDark ? '#1e293b' : '#f8fafc', borderColor: isDark ? '#334155' : '#e2e8f0' }]}>
                                <Text style={[styles.specGridLabel, { color: colors.textMuted }]}>INFERENCE SPEED</Text>
                                <Text style={[styles.specGridVal, { color: '#10b981' }]}>{selectedModel.speedRating}</Text>
                            </View>
                        </View>

                        {/* Status & Action Card */}
                        <View
                            style={[
                                styles.statusCard,
                                {
                                    backgroundColor: isDark ? '#1e1b4b' : '#f5f3ff',
                                    borderColor: isDark ? '#4338ca' : '#c4b5fd',
                                },
                            ]}
                        >
                            {selectedModel.status === 'ready' ? (
                                <View style={styles.statusContent}>
                                    <View style={styles.statusHeaderRow}>
                                        <View style={[styles.statusIconBox, { backgroundColor: '#10b981' }]}>
                                            <MaterialCommunityIcons name="check-bold" size={20} color="#ffffff" />
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                                <Text style={[styles.statusTitle, { color: colors.text }]}>
                                                    {selectedModel.isActive ? 'Active Engine' : 'Downloaded & Ready'}
                                                </Text>
                                                <View style={[styles.badgePill, { backgroundColor: '#10b981' }]}>
                                                    <Text style={styles.badgePillText}>VERIFIED</Text>
                                                </View>
                                            </View>
                                            <Text style={[styles.statusDesc, { color: colors.textSecondary }]}>
                                                {selectedModel.isActive
                                                    ? 'This model is currently powering your offline AI Assistant reasoning.'
                                                    : 'Model weights are saved on device storage. Tap below to switch to this model.'}
                                            </Text>
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
                                                <MaterialCommunityIcons name="harddisk" size={13} color="#10b981" />
                                                <Text style={{ fontSize: 11, color: isDark ? '#a7f3d0' : '#047857', fontWeight: '600' }}>
                                                    {((selectedModel.downloadedBytes / (1024 * 1024)).toFixed(1))} MB verified on device storage
                                                </Text>
                                            </View>
                                        </View>
                                    </View>

                                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                                        {!selectedModel.isActive && (
                                            <TouchableOpacity
                                                activeOpacity={0.8}
                                                onPress={() => handleSetActive(selectedModel.id)}
                                                style={[styles.actionBtnPrimary, { flex: 1, backgroundColor: '#8b5cf6' }]}
                                            >
                                                <MaterialCommunityIcons name="play-circle-outline" size={18} color="#ffffff" />
                                                <Text style={styles.actionBtnPrimaryText}>Set as Active Model</Text>
                                            </TouchableOpacity>
                                        )}
                                        <TouchableOpacity
                                            activeOpacity={0.8}
                                            onPress={() => handleDeleteModel(selectedModel)}
                                            disabled={isActionPending}
                                            style={[styles.deleteBtn, { borderColor: '#ef4444', flex: selectedModel.isActive ? 1 : undefined }]}
                                        >
                                            <MaterialCommunityIcons name="trash-can-outline" size={16} color="#ef4444" />
                                            <Text style={styles.deleteBtnText}>Reclaim ({selectedModel.sizeFormatted})</Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            ) : selectedModel.status === 'downloading' ? (
                                <View style={styles.statusContent}>
                                    <View style={styles.statusHeaderRow}>
                                        <ActivityIndicator size="small" color="#8b5cf6" style={{ marginRight: 8 }} />
                                        <View style={{ flex: 1 }}>
                                            <Text style={[styles.statusTitle, { color: colors.text }]}>
                                                Downloading {selectedModel.name}
                                            </Text>
                                            <Text style={[styles.statusDesc, { color: colors.textSecondary }]}>
                                                {selectedModel.progressPercent}% • {((selectedModel.downloadedBytes / (1024 * 1024)).toFixed(1))} MB of {selectedModel.sizeFormatted}
                                                {selectedModel.downloadSpeed ? ` • ${selectedModel.downloadSpeed}` : ''}
                                            </Text>
                                        </View>
                                    </View>

                                    <View style={[styles.progressBarBg, { backgroundColor: isDark ? '#334155' : '#e2e8f0' }]}>
                                        <View
                                            style={[
                                                styles.progressBarFill,
                                                { width: `${selectedModel.progressPercent}%`, backgroundColor: '#8b5cf6' },
                                            ]}
                                        />
                                    </View>

                                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                                        <TouchableOpacity
                                            activeOpacity={0.8}
                                            onPress={() => handlePauseDownload(selectedModel.id)}
                                            disabled={isActionPending}
                                            style={[styles.actionBtnSecondary, { borderColor: colors.border }]}
                                        >
                                            <MaterialCommunityIcons name="pause" size={16} color={colors.text} />
                                            <Text style={[styles.actionBtnSecondaryText, { color: colors.text }]}>Pause</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            activeOpacity={0.8}
                                            onPress={() => handleDeleteModel(selectedModel)}
                                            disabled={isActionPending}
                                            style={[styles.actionBtnSecondary, { borderColor: '#ef4444' }]}
                                        >
                                            <MaterialCommunityIcons name="close" size={16} color="#ef4444" />
                                            <Text style={[styles.actionBtnSecondaryText, { color: '#ef4444' }]}>Cancel</Text>
                                        </TouchableOpacity>
                                    </View>

                                    <View style={[styles.bgDownloadBanner, { backgroundColor: isDark ? '#1e293b' : '#ede9fe', borderColor: isDark ? '#334155' : '#c4b5fd' }]}>
                                        <MaterialCommunityIcons name="cloud-sync-outline" size={16} color="#8b5cf6" />
                                        <Text style={[styles.bgDownloadBannerText, { color: isDark ? '#c084fc' : '#6d28d9' }]}>
                                            Background download active • You can safely close this modal, switch tabs, or minimize CleverCash.
                                        </Text>
                                    </View>
                                </View>
                            ) : selectedModel.status === 'paused' ? (
                                <View style={styles.statusContent}>
                                    <View style={styles.statusHeaderRow}>
                                        <View style={[styles.statusIconBox, { backgroundColor: '#f59e0b' }]}>
                                            <MaterialCommunityIcons name="pause" size={20} color="#ffffff" />
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <Text style={[styles.statusTitle, { color: colors.text }]}>
                                                Download Paused ({selectedModel.progressPercent}%)
                                            </Text>
                                            <Text style={[styles.statusDesc, { color: colors.textSecondary }]}>
                                                {((selectedModel.downloadedBytes / (1024 * 1024)).toFixed(1))} MB saved. Tap Resume to continue downloading without restarting.
                                            </Text>
                                        </View>
                                    </View>

                                    <View style={[styles.progressBarBg, { backgroundColor: isDark ? '#334155' : '#e2e8f0' }]}>
                                        <View
                                            style={[
                                                styles.progressBarFill,
                                                { width: `${selectedModel.progressPercent}%`, backgroundColor: '#f59e0b' },
                                            ]}
                                        />
                                    </View>

                                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                                        <TouchableOpacity
                                            activeOpacity={0.85}
                                            onPress={() => handleStartDownload(selectedModel.id)}
                                            disabled={isActionPending}
                                            style={[styles.actionBtnPrimary, { flex: 1, backgroundColor: '#8b5cf6' }]}
                                        >
                                            <MaterialCommunityIcons name="play" size={18} color="#ffffff" />
                                            <Text style={styles.actionBtnPrimaryText}>Resume Download</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            activeOpacity={0.8}
                                            onPress={() => handleDeleteModel(selectedModel)}
                                            disabled={isActionPending}
                                            style={[styles.actionBtnSecondary, { borderColor: '#ef4444' }]}
                                        >
                                            <MaterialCommunityIcons name="trash-can-outline" size={16} color="#ef4444" />
                                            <Text style={[styles.actionBtnSecondaryText, { color: '#ef4444' }]}>Discard</Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            ) : selectedModel.status === 'error' ? (
                                <View style={styles.statusContent}>
                                    <View style={styles.statusHeaderRow}>
                                        <View style={[styles.statusIconBox, { backgroundColor: '#ef4444' }]}>
                                            <MaterialCommunityIcons name="alert-circle-outline" size={20} color="#ffffff" />
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <Text style={[styles.statusTitle, { color: colors.text }]}>
                                                Download Interrupted
                                            </Text>
                                            <Text style={[styles.statusDesc, { color: colors.textSecondary }]}>
                                                Network error while streaming model weights. Please check your connection and retry.
                                            </Text>
                                        </View>
                                    </View>

                                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                                        <TouchableOpacity
                                            activeOpacity={0.85}
                                            onPress={() => handleStartDownload(selectedModel.id)}
                                            disabled={isActionPending}
                                            style={[styles.actionBtnPrimary, { flex: 1, backgroundColor: '#8b5cf6' }]}
                                        >
                                            <MaterialCommunityIcons name="reload" size={18} color="#ffffff" />
                                            <Text style={styles.actionBtnPrimaryText}>Retry Download</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            activeOpacity={0.8}
                                            onPress={() => handleDeleteModel(selectedModel)}
                                            disabled={isActionPending}
                                            style={[styles.actionBtnSecondary, { borderColor: colors.border }]}
                                        >
                                            <MaterialCommunityIcons name="close" size={16} color={colors.text} />
                                            <Text style={[styles.actionBtnSecondaryText, { color: colors.text }]}>Dismiss</Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            ) : (
                                <View style={styles.statusContent}>
                                    <View style={styles.statusHeaderRow}>
                                        <View style={[styles.statusIconBox, { backgroundColor: '#8b5cf6' }]}>
                                            <MaterialCommunityIcons name="download" size={20} color="#ffffff" />
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <Text style={[styles.statusTitle, { color: colors.text }]}>
                                                Model Not Downloaded
                                            </Text>
                                            <Text style={[styles.statusDesc, { color: colors.textSecondary }]}>
                                                Download weights once to run 100% offline with zero cloud tracking.
                                            </Text>
                                        </View>
                                    </View>

                                    <TouchableOpacity
                                        activeOpacity={0.85}
                                        onPress={() => handleStartDownload(selectedModel.id)}
                                        disabled={isActionPending}
                                        style={[styles.actionBtnPrimary, { backgroundColor: '#8b5cf6', marginTop: 14 }]}
                                    >
                                        {isActionPending ? (
                                            <ActivityIndicator size="small" color="#ffffff" />
                                        ) : (
                                            <>
                                                <MaterialCommunityIcons name="download" size={20} color="#ffffff" />
                                                <Text style={styles.actionBtnPrimaryText}>
                                                    Download {selectedModel.name} ({selectedModel.sizeFormatted})
                                                </Text>
                                            </>
                                        )}
                                    </TouchableOpacity>

                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, justifyContent: 'center' }}>
                                        <MaterialCommunityIcons name="cloud-download-outline" size={14} color="#10b981" />
                                        <Text style={{ fontSize: 11.5, color: colors.textSecondary, fontWeight: '600' }}>
                                            Background download enabled • Safely continues when minimized
                                        </Text>
                                    </View>
                                </View>
                            )}
                        </View>

                        {/* ACCURACY BREAKDOWN: Which prompts this model can answer accurately */}
                        <View style={styles.sectionWrap}>
                            <View style={styles.sectionHeaderRow}>
                                <MaterialCommunityIcons name="target" size={18} color="#10b981" />
                                <Text style={[styles.sectionTitle, { color: colors.text }]}>
                                    Prompts This Model Answers Accurately:
                                </Text>
                            </View>

                            <View style={[styles.accurateCard, { backgroundColor: isDark ? '#1e293b' : '#f8fafc', borderColor: isDark ? '#334155' : '#e2e8f0' }]}>
                                {selectedModel.accurateFor.map((item, idx) => (
                                    <View key={idx} style={styles.accurateRow}>
                                        <MaterialCommunityIcons name="check-circle" size={16} color="#10b981" style={{ marginTop: 2 }} />
                                        <Text style={[styles.accurateText, { color: colors.text }]}>
                                            {item}
                                        </Text>
                                    </View>
                                ))}
                            </View>
                        </View>

                        {/* RECOMMENDED PROMPTS */}
                        <View style={styles.sectionWrap}>
                            <Text style={[styles.sectionTitle, { color: colors.text }]}>
                                Recommended Test Queries:
                            </Text>
                            <View style={styles.promptsRow}>
                                {selectedModel.recommendedPrompts.map((prompt, pIdx) => (
                                    <TouchableOpacity
                                        key={pIdx}
                                        activeOpacity={0.7}
                                        onPress={() => {
                                            if (onSelectPrompt) {
                                                onSelectPrompt(prompt);
                                                onClose();
                                            }
                                        }}
                                        style={[
                                            styles.promptChip,
                                            {
                                                backgroundColor: isDark ? '#1e1c2e' : '#f5f3ff',
                                                borderColor: isDark ? '#4338ca' : '#c4b5fd',
                                            },
                                        ]}
                                    >
                                        <Text style={[styles.promptChipText, { color: isDark ? '#c4b5fd' : '#6d28d9' }]}>
                                            &ldquo;{prompt}&rdquo;
                                        </Text>
                                        <MaterialCommunityIcons name="arrow-top-right" size={13} color={colors.textSecondary} />
                                    </TouchableOpacity>
                                ))}
                            </View>
                        </View>
                    </ScrollView>
                </View>
            </View>
        </Modal>
    );
};

const styles = StyleSheet.create({
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.6)',
        justifyContent: 'flex-end',
    },
    backdrop: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
    },
    sheetContainer: {
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        paddingHorizontal: 18,
        paddingTop: 8,
        height: '88%',
    },
    handleContainer: {
        alignItems: 'center',
        paddingVertical: 6,
        marginBottom: 2,
    },
    handleBar: {
        width: 38,
        height: 4,
        borderRadius: 2,
    },
    sheetHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingBottom: 14,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    headerTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        flex: 1,
    },
    aiIconBadge: {
        width: 38,
        height: 38,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    sheetTitle: {
        fontSize: 17,
        fontWeight: '800',
    },
    sheetSubtitle: {
        fontSize: 12,
        marginTop: 2,
    },
    badgePill: {
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 6,
    },
    badgePillText: {
        fontSize: 9,
        fontWeight: '800',
        color: '#ffffff',
        letterSpacing: 0.5,
    },
    closeBtn: {
        width: 32,
        height: 32,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: 8,
    },
    tabsContainer: {
        marginTop: 12,
        marginBottom: 6,
    },
    tabsRow: {
        flexDirection: 'row',
        gap: 8,
        paddingHorizontal: 2,
    },
    tabItem: {
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 16,
        borderWidth: 1,
        position: 'relative',
    },
    tabItemText: {
        fontSize: 12.5,
        fontWeight: '800',
    },
    tabSizeBadge: {
        paddingHorizontal: 6,
        paddingVertical: 1,
        borderRadius: 6,
    },
    tabSizeBadgeText: {
        fontSize: 10,
        fontWeight: '700',
    },
    activeDotBadge: {
        width: 6,
        height: 6,
        borderRadius: 3,
        backgroundColor: '#10b981',
    },
    scrollContent: {
        paddingVertical: 14,
        gap: 14,
    },
    modelHeaderBox: {
        gap: 4,
    },
    modelMainTitle: {
        fontSize: 18,
        fontWeight: '900',
        letterSpacing: -0.3,
    },
    modelTagline: {
        fontSize: 12.5,
        lineHeight: 18,
    },
    modelBadgePill: {
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
    },
    modelBadgePillText: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.5,
    },
    specsGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    specGridItem: {
        flex: 1,
        minWidth: '47%',
        padding: 10,
        borderRadius: 12,
        borderWidth: 1,
    },
    specGridLabel: {
        fontSize: 9.5,
        fontWeight: '800',
        letterSpacing: 0.5,
        marginBottom: 3,
    },
    specGridVal: {
        fontSize: 12,
        fontWeight: '700',
    },
    statusCard: {
        borderRadius: 18,
        borderWidth: 1.5,
        padding: 16,
    },
    statusContent: {
        width: '100%',
    },
    statusHeaderRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 12,
    },
    statusIconBox: {
        width: 36,
        height: 36,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    statusTitle: {
        fontSize: 15,
        fontWeight: '800',
        marginBottom: 3,
    },
    statusDesc: {
        fontSize: 12.5,
        lineHeight: 18,
    },
    progressBarBg: {
        height: 8,
        borderRadius: 4,
        overflow: 'hidden',
        marginTop: 14,
    },
    progressBarFill: {
        height: '100%',
        borderRadius: 4,
    },
    actionBtnPrimary: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        borderRadius: 14,
        gap: 8,
    },
    actionBtnPrimaryText: {
        color: '#ffffff',
        fontSize: 13.5,
        fontWeight: '800',
    },
    actionBtnSecondary: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 1,
        gap: 6,
    },
    actionBtnSecondaryText: {
        fontSize: 13,
        fontWeight: '700',
    },
    deleteBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 10,
        paddingHorizontal: 14,
        borderRadius: 12,
        borderWidth: 1,
        gap: 6,
    },
    deleteBtnText: {
        color: '#ef4444',
        fontSize: 12.5,
        fontWeight: '700',
    },
    sectionWrap: {
        gap: 8,
    },
    sectionHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    sectionTitle: {
        fontSize: 13.5,
        fontWeight: '800',
    },
    accurateCard: {
        padding: 12,
        borderRadius: 16,
        borderWidth: 1,
        gap: 10,
    },
    accurateRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
    },
    accurateText: {
        flex: 1,
        fontSize: 12.5,
        lineHeight: 18,
        fontWeight: '600',
    },
    promptsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
    },
    promptChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 10,
        borderWidth: 1,
    },
    promptChipText: {
        fontSize: 12,
        fontWeight: '700',
    },
    bgDownloadBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderRadius: 10,
        borderWidth: 1,
        marginTop: 10,
        gap: 6,
    },
    bgDownloadBannerText: {
        fontSize: 11.5,
        fontWeight: '700',
        flex: 1,
        lineHeight: 16,
    },
});

export default GemmaModelModal;
