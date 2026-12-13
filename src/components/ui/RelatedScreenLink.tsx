import React from 'react';
import { StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../context/ThemeContext';

export interface RelatedScreenLinkProps {
    icon?: keyof typeof MaterialCommunityIcons.glyphMap;
    prompt: string;
    actionLabel: string;
    onPress: () => void;
    style?: StyleProp<ViewStyle>;
    testID?: string;
}

/**
 * Compact single-line cross-screen hint linking to a related screen
 * (e.g., "Looking for updating balance?" -> "Fix Balances").
 */
export const RelatedScreenLink = React.memo(function RelatedScreenLink({
    icon = 'arrow-right-circle-outline',
    prompt,
    actionLabel,
    onPress,
    style,
    testID,
}: RelatedScreenLinkProps) {
    const { colors, isDark } = useAppTheme();

    return (
        <TouchableOpacity
            testID={testID}
            activeOpacity={0.72}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={`${prompt} ${actionLabel}`}
            style={[
                styles.container,
                {
                    backgroundColor: isDark ? 'rgba(99, 102, 241, 0.08)' : '#f8faff',
                    borderColor: isDark ? 'rgba(99, 102, 241, 0.24)' : '#e0e7ff',
                },
                style,
            ]}
        >
            <View style={styles.leftRow}>
                <MaterialCommunityIcons
                    name={icon}
                    size={15}
                    color={colors.primary}
                    style={styles.icon}
                />
                <Text
                    style={[styles.prompt, { color: colors.textSecondary }]}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                >
                    {prompt}
                </Text>
            </View>
            <View style={styles.rightRow}>
                <Text style={[styles.actionLabel, { color: colors.primary }]} numberOfLines={1}>
                    {actionLabel}
                </Text>
                <MaterialCommunityIcons name="chevron-right" size={15} color={colors.primary} />
            </View>
        </TouchableOpacity>
    );
});

const styles = StyleSheet.create({
    container: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 11,
        paddingVertical: 7,
        borderRadius: 11,
        borderWidth: 1,
        gap: 8,
    },
    leftRow: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
        minWidth: 0,
    },
    icon: {
        marginRight: 6,
        flexShrink: 0,
    },
    prompt: {
        fontSize: 11.5,
        fontWeight: '500',
        flexShrink: 1,
    },
    rightRow: {
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 0,
        gap: 1,
    },
    actionLabel: {
        fontSize: 11.5,
        fontWeight: '700',
    },
});
