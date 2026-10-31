// src/components/GemmaModelModal.tsx
import React, { useState, useEffect, useCallback } from 'react';
import {
    View, Text, StyleSheet, Modal, TouchableOpacity,
    ScrollView, ActivityIndicator, Alert, Linking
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
    cancelModelDownload,
    setActiveModel,
    loadOnDeviceGemmaModel,
    initAiModelService,
    getAiStorageBreakdown,
    deleteStoredModelFile,
    deleteAllAiModels,
    AiStorageBreakdown,
    formatBytes,
} from '../services/AiModelService';

interface GemmaModelModalProps {
    visible: boolean;
    onClose: () => void;
    onModelReady?: () => void;
}

export const GemmaModelModal: React.FC<GemmaModelModalProps> = ({
    visible,
    onClose,
    onModelReady,
}) => {
    const insets = useSafeAreaInsets();
    const { colors, isDark } = useAppTheme();

    const [models, setModels] = useState<AiModelSpec[]>(getAllModelSpecs());
    const [activeModel, setActiveModelSpec] = useState<AiModelSpec>(getActiveModelSpec());
    const [selectedTabId, setSelectedTabId] = useState<ModelId>(activeModel.id);
    const [isActionPending, setIsActionPending] = useState(false);
    const [storageBreakdown, setStorageBreakdown] = useState<AiStorageBreakdown | null>(null);

    const refreshStorage = useCallback(async () => {
        const info = await getAiStorageBreakdown();
        setStorageBreakdown(info);
    }, []);

    useEffect(() => {
        let isMounted = true;
        if (visible) {
            initAiModelService().then(() => {
                getAiStorageBreakdown().then((info) => {
                    if (isMounted) {
                        setStorageBreakdown(info);
                    }
                });
            });
        }
        return () => {
            isMounted = false;
        };
    }, [visible]);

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
            // Kick off background-resumable download or instant verification if file already exists
            const success = await startModelDownload(id);
            if (success && onModelReady) {
                onModelReady();
            }
            await refreshStorage();
        } catch (e: any) {
            Alert.alert('Download Error', e?.message || 'Could not download model.');
        } finally {
            setIsActionPending(false);
        }
    };

    const handlePauseDownload = async (id: ModelId) => {
        setIsActionPending(true);
        try {
            await pauseModelDownload(id);
            await refreshStorage();
        } finally {
            setIsActionPending(false);
        }
    };

    const handleCancelDownload = async (id: ModelId) => {
        setIsActionPending(true);
        try {
            await cancelModelDownload(id);
            await refreshStorage();
        } catch (e: any) {
            console.warn('[GemmaModelModal] cancel error:', e);
        } finally {
            setIsActionPending(false);
        }
    };

    const handleSetActive = async (id: ModelId) => {
        setIsActionPending(true);
        try {
            const spec = models.find((m) => m.id === id);
            // Verify and test load the model into memory
            await loadOnDeviceGemmaModel(id);
            await setActiveModel(id);
            Alert.alert('Model Activated', `${spec?.name || 'Model'} is loaded and ready for questions.`);
        } catch (e: any) {
            Alert.alert(
                'Model Loading Error',
                e?.message || 'Could not load this model into device memory.'
            );
            await initAiModelService();
        } finally {
            setIsActionPending(false);
            await refreshStorage();
        }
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
                            await refreshStorage();
                        } finally {
                            setIsActionPending(false);
                        }
                    },
                },
            ]
        );
    };

    const handleDeleteSpecificFile = (filePath: string, fileName: string, sizeFormatted: string) => {
        Alert.alert(
            `Delete ${fileName}`,
            `Permanently delete this AI model file from device storage? This will free ${sizeFormatted}.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete File',
                    style: 'destructive',
                    onPress: async () => {
                        setIsActionPending(true);
                        try {
                            await deleteStoredModelFile(filePath);
                            await refreshStorage();
                        } finally {
                            setIsActionPending(false);
                        }
                    },
                },
            ]
        );
    };

    const handleDeleteAllAiModels = () => {
        if (!storageBreakdown || storageBreakdown.totalBytes === 0) return;
        Alert.alert(
            'Clean Up All AI Storage',
            `Delete all on-device AI models and reclaim ${storageBreakdown.totalFormatted} of storage?\n\nYour transactions, categories, and account data will NOT be touched.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete All',
                    style: 'destructive',
                    onPress: async () => {
                        setIsActionPending(true);
                        try {
                            await deleteAllAiModels();
                            await refreshStorage();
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
                                    100% Private Offline Financial Intelligence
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
                        {/* Model Selection & Accuracy Guide Link */}
                        <TouchableOpacity
                            activeOpacity={0.82}
                            onPress={() => Linking.openURL('https://clevercash.online/ai-models')}
                            style={[
                                styles.guideBanner,
                                {
                                    backgroundColor: isDark ? '#1e1b4b' : '#f5f3ff',
                                    borderColor: isDark ? '#6366f1' : '#c7d2fe',
                                },
                            ]}
                        >
                            <View style={styles.guideBannerLeft}>
                                <View style={[styles.guideIconBox, { backgroundColor: isDark ? '#312e81' : '#ede9fe' }]}>
                                    <MaterialCommunityIcons name="compass-outline" size={20} color="#8b5cf6" />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                        <Text style={[styles.guideBannerTitle, { color: colors.text }]}>
                                            Model Selection & Accuracy Guide
                                        </Text>
                                        <View style={[styles.guideNewBadge, { backgroundColor: '#8b5cf6' }]}>
                                            <Text style={styles.guideNewBadgeText}>GUIDE</Text>
                                        </View>
                                    </View>
                                    <Text style={[styles.guideBannerSubtitle, { color: colors.textSecondary }]}>
                                        Compare speed, accuracy ratings & RAM on clevercash.online
                                    </Text>
                                </View>
                            </View>
                            <MaterialCommunityIcons name="open-in-new" size={17} color="#8b5cf6" style={{ marginLeft: 6 }} />
                        </TouchableOpacity>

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
                                <Text style={[styles.specGridLabel, { color: colors.textMuted }]}>RAM USAGE</Text>
                                <Text style={[styles.specGridVal, { color: colors.text }]}>{selectedModel.ramUsage}</Text>
                            </View>
                            <View style={[styles.specGridItem, { backgroundColor: isDark ? '#1e293b' : '#f8fafc', borderColor: isDark ? '#334155' : '#e2e8f0' }]}>
                                <Text style={[styles.specGridLabel, { color: colors.textMuted }]}>DEVICE</Text>
                                <Text style={[styles.specGridVal, { color: colors.text }]} numberOfLines={1}>{selectedModel.deviceRequirement}</Text>
                            </View>
                            <View style={[styles.specGridItem, { backgroundColor: isDark ? '#1e293b' : '#f8fafc', borderColor: isDark ? '#334155' : '#e2e8f0' }]}>
                                <Text style={[styles.specGridLabel, { color: colors.textMuted }]}>DOWNLOAD</Text>
                                <Text style={[styles.specGridVal, { color: colors.text }]}>{selectedModel.sizeFormatted}</Text>
                            </View>
                            <View style={[styles.specGridItem, { backgroundColor: isDark ? '#1e293b' : '#f8fafc', borderColor: isDark ? '#334155' : '#e2e8f0' }]}>
                                <Text style={[styles.specGridLabel, { color: colors.textMuted }]}>SPEED</Text>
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
                                            onPress={() => handleCancelDownload(selectedModel.id)}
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

                                    {selectedModel.downloadedBytes > 0 && (
                                        <TouchableOpacity
                                            activeOpacity={0.8}
                                            onPress={() => handleDeleteModel(selectedModel)}
                                            disabled={isActionPending}
                                            style={[styles.deleteBtn, { borderColor: '#ef4444', marginTop: 10, width: '100%', justifyContent: 'center' }]}
                                        >
                                            <MaterialCommunityIcons name="trash-can-outline" size={16} color="#ef4444" />
                                            <Text style={styles.deleteBtnText}>
                                                Delete Partial File ({formatBytes(selectedModel.downloadedBytes)})
                                            </Text>
                                        </TouchableOpacity>
                                    )}

                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, justifyContent: 'center' }}>
                                        <MaterialCommunityIcons name="cloud-download-outline" size={14} color="#10b981" />
                                        <Text style={{ fontSize: 11.5, color: colors.textSecondary, fontWeight: '600' }}>
                                            Background download enabled • Safely continues when minimized
                                        </Text>
                                    </View>
                                </View>
                            )}
                        </View>

                        {/* ── Device AI Storage & Cleanup ── */}
                        <View
                            style={[
                                styles.storageCard,
                                {
                                    backgroundColor: isDark ? '#1e293b' : '#f8fafc',
                                    borderColor: isDark ? '#334155' : '#e2e8f0',
                                },
                            ]}
                        >
                            <View style={styles.storageHeaderRow}>
                                <View style={[styles.storageIconBox, { backgroundColor: isDark ? '#0f172a' : '#e0f2fe' }]}>
                                    <MaterialCommunityIcons name="harddisk" size={18} color={isDark ? '#38bdf8' : '#0284c7'} />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.storageTitle, { color: colors.text }]}>
                                        Device AI Storage
                                    </Text>
                                    <Text style={[styles.storageSubtitle, { color: colors.textSecondary }]}>
                                        {storageBreakdown?.totalFormatted || '0 B'} used across {storageBreakdown?.files?.length || 0} file(s)
                                    </Text>
                                </View>
                                {storageBreakdown && storageBreakdown.totalBytes > 0 && (
                                    <TouchableOpacity
                                        activeOpacity={0.7}
                                        onPress={handleDeleteAllAiModels}
                                        style={[styles.storageCleanAllPill, { borderColor: '#ef4444' }]}
                                    >
                                        <MaterialCommunityIcons name="delete-sweep-outline" size={14} color="#ef4444" />
                                        <Text style={styles.storageCleanAllPillText}>Delete All</Text>
                                    </TouchableOpacity>
                                )}
                            </View>

                            {/* Files List */}
                            {storageBreakdown?.files && storageBreakdown.files.length > 0 ? (
                                <View style={styles.storageFilesList}>
                                    {storageBreakdown.files.map((file, idx) => (
                                        <View
                                            key={idx}
                                            style={[
                                                styles.storageFileRow,
                                                {
                                                    backgroundColor: isDark ? '#0f172a' : '#ffffff',
                                                    borderColor: file.isOrphan ? '#ef4444' : (isDark ? '#334155' : '#e2e8f0'),
                                                },
                                            ]}
                                        >
                                            <View style={{ flex: 1 }}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                                    <Text style={[styles.storageFileName, { color: colors.text }]} numberOfLines={1}>
                                                        {file.modelName || file.fileName}
                                                    </Text>
                                                    {file.isOrphan && (
                                                        <View style={[styles.badgePill, { backgroundColor: '#ef4444' }]}>
                                                            <Text style={styles.badgePillText}>OLD / UNUSED</Text>
                                                        </View>
                                                    )}
                                                </View>
                                                <Text style={[styles.storageFileSize, { color: colors.textSecondary }]}>
                                                    {file.sizeFormatted} • {file.fileName}
                                                </Text>
                                            </View>

                                            <TouchableOpacity
                                                activeOpacity={0.7}
                                                onPress={() => handleDeleteSpecificFile(file.filePath, file.fileName, file.sizeFormatted)}
                                                disabled={isActionPending}
                                                style={[styles.storageDeleteBtn, { borderColor: '#ef4444' }]}
                                            >
                                                <MaterialCommunityIcons name="trash-can-outline" size={15} color="#ef4444" />
                                                <Text style={styles.storageDeleteBtnText}>Delete</Text>
                                            </TouchableOpacity>
                                        </View>
                                    ))}
                                </View>
                            ) : (
                                <View style={styles.storageEmptyRow}>
                                    <MaterialCommunityIcons name="check-circle-outline" size={16} color="#10b981" />
                                    <Text style={[styles.storageEmptyText, { color: colors.textSecondary }]}>
                                        No AI models stored on device. Storage is clean.
                                    </Text>
                                </View>
                            )}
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
    guideBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: 12,
        borderRadius: 16,
        borderWidth: 1.5,
        marginBottom: 14,
    },
    guideBannerLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        flex: 1,
    },
    guideIconBox: {
        width: 36,
        height: 36,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    guideBannerTitle: {
        fontSize: 13,
        fontWeight: '700',
    },
    guideBannerSubtitle: {
        fontSize: 11,
        marginTop: 2,
        lineHeight: 15,
    },
    guideNewBadge: {
        paddingHorizontal: 5,
        paddingVertical: 1.5,
        borderRadius: 4,
    },
    guideNewBadgeText: {
        fontSize: 8.5,
        fontWeight: '800',
        color: '#ffffff',
        letterSpacing: 0.5,
    },
    testBenchBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 12,
        borderRadius: 14,
        borderWidth: 1.5,
        marginBottom: 14,
    },
    testBenchBannerTitle: {
        fontSize: 13,
        fontWeight: '700',
    },
    testBenchBannerSubtitle: {
        fontSize: 11,
        marginTop: 2,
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
    storageCard: {
        marginTop: 16,
        padding: 14,
        borderRadius: 16,
        borderWidth: 1,
        marginBottom: 10,
    },
    storageHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    storageIconBox: {
        width: 36,
        height: 36,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    storageTitle: {
        fontSize: 13.5,
        fontWeight: '800',
    },
    storageSubtitle: {
        fontSize: 11.5,
        fontWeight: '600',
        marginTop: 2,
    },
    storageCleanAllPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 8,
        borderWidth: 1,
    },
    storageCleanAllPillText: {
        fontSize: 11,
        fontWeight: '800',
        color: '#ef4444',
    },
    storageFilesList: {
        marginTop: 12,
        gap: 8,
    },
    storageFileRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 9,
        borderRadius: 12,
        borderWidth: 1,
        gap: 8,
    },
    storageFileName: {
        fontSize: 12.5,
        fontWeight: '700',
    },
    storageFileSize: {
        fontSize: 11,
        fontWeight: '500',
        marginTop: 2,
    },
    storageDeleteBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        borderWidth: 1,
    },
    storageDeleteBtnText: {
        fontSize: 11,
        fontWeight: '700',
        color: '#ef4444',
    },
    storageEmptyRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 10,
    },
    storageEmptyText: {
        fontSize: 11.5,
        fontWeight: '600',
    },
});

export default GemmaModelModal;
