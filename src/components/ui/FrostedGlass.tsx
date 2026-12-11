import React, { useMemo } from 'react';
import { StyleProp, StyleSheet, View, ViewProps, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { AppColors, useAppTheme } from '../../context/ThemeContext';

export type GlassElevation = 'low' | 'medium' | 'high';
export type GlassSheenVariant = 'default' | 'accent' | 'subtle';

export interface GlassCardStyleOptions {
    borderRadius?: number;
    elevated?: GlassElevation;
    backgroundColor?: string;
    borderColor?: string;
    preserveFlatBorder?: boolean;
}

/**
 * Computes lifted edge-only frosted-glass card styling:
 * - Card interior remains true to theme darkness/lightness (no washed-out white fill).
 * - Edges get specular glass bevel borders + deep floating elevation so cards pop off the screen.
 */
export function getGlassCardStyle(
    colors: AppColors,
    isDark: boolean,
    frostedGlass = true,
    options: GlassCardStyleOptions = {}
): ViewStyle {
    const {
        borderRadius,
        elevated = 'medium',
        backgroundColor,
        borderColor,
        preserveFlatBorder = false,
    } = options;

    if (frostedGlass === false) {
        return {
            ...(backgroundColor ? { backgroundColor } : { backgroundColor: colors.card }),
            borderWidth: isDark || preserveFlatBorder ? 1 : StyleSheet.hairlineWidth,
            borderColor: borderColor ?? colors.border,
            elevation: 1,
            shadowColor: '#000000',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: isDark ? 0.18 : 0.04,
            shadowRadius: 2,
            ...(borderRadius !== undefined ? { borderRadius } : {}),
        };
    }

    const isMidnight = colors.background === '#000000';
    // Keep interior clean and rich (no white wash); only edges shimmer like glass.
    const glassSurfaceColor =
        backgroundColor ??
        (isMidnight ? '#0e1118' : isDark ? '#1b1d24' : '#ffffff');

    const defaultBorderColor = isMidnight
        ? 'rgba(148, 163, 184, 0.24)'
        : isDark
            ? 'rgba(255, 255, 255, 0.14)'
            : 'rgba(148, 163, 184, 0.30)';

    const topHighlightColor = isMidnight
        ? 'rgba(255, 255, 255, 0.34)'
        : isDark
            ? 'rgba(255, 255, 255, 0.26)'
            : 'rgba(255, 255, 255, 0.98)';

    const leftHighlightColor = isMidnight
        ? 'rgba(255, 255, 255, 0.20)'
        : isDark
            ? 'rgba(255, 255, 255, 0.16)'
            : 'rgba(226, 232, 240, 0.9)';

    const elevationLevel = elevated === 'high' ? 9 : elevated === 'low' ? 4 : 7;
    const shadowHeight = elevated === 'high' ? 8 : elevated === 'low' ? 3 : 6;
    const shadowBlur = elevated === 'high' ? 18 : elevated === 'low' ? 8 : 14;
    const shadowAlpha = isMidnight
        ? elevated === 'high' ? 0.32 : 0.25
        : isDark
            ? elevated === 'high' ? 0.5 : 0.42
            : elevated === 'high' ? 0.16 : 0.12;

    return {
        backgroundColor: glassSurfaceColor,
        borderWidth: 1,
        borderColor: borderColor ?? defaultBorderColor,
        ...(borderColor ? {} : { borderTopColor: topHighlightColor, borderLeftColor: leftHighlightColor }),
        elevation: elevationLevel,
        shadowColor: isMidnight ? '#6366f1' : isDark ? '#000000' : '#0f172a',
        shadowOffset: { width: 0, height: shadowHeight },
        shadowOpacity: shadowAlpha,
        shadowRadius: shadowBlur,
        ...(borderRadius !== undefined ? { borderRadius } : {}),
    };
}

interface GlassSheenOverlayProps {
    borderRadius?: number;
    active?: boolean;
    variant?: GlassSheenVariant;
}

/**
 * Renders edge-only optical glass reflections:
 * - Zero white overlay across the card center.
 * - Razor-thin top & inner glass rim highlights with a subtle top-edge refraction band.
 */
export const GlassSheenOverlay: React.FC<GlassSheenOverlayProps> = React.memo(function GlassSheenOverlay({
    borderRadius = 20,
    active,
    variant = 'default',
}) {
    const { isDark, frostedGlass } = useAppTheme();
    const isEnabled = active !== undefined ? active : frostedGlass !== false;

    const palette = useMemo(() => {
        const topEdgeStreakColors: [string, string, string, string] =
            variant === 'accent'
                ? [
                    'rgba(255, 255, 255, 0.04)',
                    'rgba(255, 255, 255, 0.45)',
                    'rgba(255, 255, 255, 0.18)',
                    'rgba(255, 255, 255, 0.04)',
                ]
                : isDark
                    ? [
                        'rgba(255, 255, 255, 0.02)',
                        'rgba(255, 255, 255, 0.36)',
                        'rgba(165, 180, 252, 0.18)',
                        'rgba(255, 255, 255, 0.02)',
                    ]
                    : [
                        'rgba(148, 163, 184, 0.12)',
                        'rgba(255, 255, 255, 0.96)',
                        'rgba(199, 210, 254, 0.55)',
                        'rgba(148, 163, 184, 0.12)',
                    ];

        const topBevelFadeColors: [string, string] =
            variant === 'subtle'
                ? isDark
                    ? ['rgba(255, 255, 255, 0.045)', 'rgba(255, 255, 255, 0.0)']
                    : ['rgba(226, 232, 240, 0.22)', 'rgba(255, 255, 255, 0.0)']
                : variant === 'accent'
                    ? ['rgba(255, 255, 255, 0.12)', 'rgba(255, 255, 255, 0.0)']
                    : isDark
                        ? ['rgba(255, 255, 255, 0.075)', 'rgba(255, 255, 255, 0.0)']
                        : ['rgba(226, 232, 240, 0.34)', 'rgba(255, 255, 255, 0.0)'];

        const innerRimBorder = isDark
            ? 'rgba(255, 255, 255, 0.075)'
            : 'rgba(148, 163, 184, 0.16)';
        const innerTopRimBorder = isDark
            ? 'rgba(255, 255, 255, 0.22)'
            : 'rgba(255, 255, 255, 0.85)';
        const bottomEdgeGlow = isDark
            ? 'rgba(255, 255, 255, 0.06)'
            : 'rgba(148, 163, 184, 0.22)';

        return {
            topEdgeStreakColors,
            topBevelFadeColors,
            innerRimBorder,
            innerTopRimBorder,
            bottomEdgeGlow,
        };
    }, [isDark, variant]);

    if (!isEnabled) return null;

    return (
        <View
            pointerEvents="none"
            testID="frosted-glass-sheen"
            style={[styles.overlayContainer, { borderRadius }]}
        >
            {/* Inner bevel border frame (zero tint on center) */}
            <View
                style={[
                    styles.innerGlassFrame,
                    {
                        borderRadius: Math.max(0, borderRadius - 1),
                        borderColor: palette.innerRimBorder,
                        borderTopColor: palette.innerTopRimBorder,
                        borderLeftColor: palette.innerTopRimBorder,
                    },
                ]}
            />
            {/* Narrow top-edge glass light refraction band (kept strictly near top edge) */}
            <LinearGradient
                colors={palette.topBevelFadeColors}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.topEdgeRefraction}
            />
            {/* Horizontal top edge glass highlight glint */}
            <LinearGradient
                colors={palette.topEdgeStreakColors}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={styles.topEdgeLine}
            />
            {/* Subtle bottom chamfer edge */}
            <View style={[styles.bottomEdgeLine, { backgroundColor: palette.bottomEdgeGlow }]} />
        </View>
    );
});

interface FrostedSurfaceProps extends ViewProps {
    borderRadius?: number;
    elevated?: GlassElevation;
    sheenVariant?: GlassSheenVariant;
    backgroundColor?: string;
    borderColor?: string;
    style?: StyleProp<ViewStyle>;
    children?: React.ReactNode;
}

/**
 * Reusable frosted glass container card that pops off the background
 * with edge-only glass refraction while preserving clean interior contrast.
 */
export const FrostedSurface: React.FC<FrostedSurfaceProps> = React.memo(function FrostedSurface({
    borderRadius = 20,
    elevated = 'medium',
    sheenVariant = 'default',
    backgroundColor,
    borderColor,
    style,
    children,
    ...rest
}) {
    const { colors, isDark, frostedGlass } = useAppTheme();
    const glassStyle = useMemo(
        () =>
            getGlassCardStyle(colors, isDark, frostedGlass, {
                borderRadius,
                elevated,
                backgroundColor,
                borderColor,
            }),
        [colors, isDark, frostedGlass, borderRadius, elevated, backgroundColor, borderColor]
    );

    return (
        <View style={[glassStyle, style]} {...rest}>
            <GlassSheenOverlay borderRadius={borderRadius} variant={sheenVariant} />
            {children}
        </View>
    );
});

const styles = StyleSheet.create({
    overlayContainer: {
        ...StyleSheet.absoluteFill,
        overflow: 'hidden',
    },
    innerGlassFrame: {
        ...StyleSheet.absoluteFill,
        margin: 1,
        borderWidth: StyleSheet.hairlineWidth,
        backgroundColor: 'transparent',
    },
    topEdgeRefraction: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: 11,
    },
    topEdgeLine: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: 1.5,
    },
    bottomEdgeLine: {
        position: 'absolute',
        bottom: 0,
        left: 12,
        right: 12,
        height: StyleSheet.hairlineWidth,
    },
});
