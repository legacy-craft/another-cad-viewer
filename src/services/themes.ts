import type { ThemePaletteId } from '@/src/types/cad';

export interface CadThemeDefinition {
  id: ThemePaletteId;
  name: string;
  subtitle: string;
  defaultDarkStudio: boolean;
  swatches: [string, string, string];
  cssVars: Record<string, string>;
  viewport: {
    darkBg: number;
    lightBg: number;
    darkGridMajor: number;
    darkGridMinor: number;
    lightGridMajor: number;
    lightGridMinor: number;
    darkEdge: number;
    lightEdge: number;
    selectedEmissive: number;
    xrayHex: number;
    sectionFrameHex: number;
    measureA: number;
    measureB: number;
    measureInactive: number;
  };
}

export const CAD_THEME_LIST: CadThemeDefinition[] = [
  {
    id: 'nordic',
    name: 'Nordic Frost',
    subtitle: 'Soft arctic charcoal & ice',
    defaultDarkStudio: true,
    swatches: ['#2E3440', '#88C0D0', '#EBCB8B'],
    cssVars: {
      '--cad-canvas': '#2E3440',
      '--cad-canvas-92': 'rgba(46, 52, 64, 0.92)',
      '--cad-panel': '#3B4252',
      '--cad-panel-95': 'rgba(59, 66, 82, 0.95)',
      '--cad-inset': '#2E3440',
      '--cad-inset-85': 'rgba(46, 52, 64, 0.85)',
      '--cad-hover': '#434C5E',
      '--cad-border': '#4C566A',
      '--cad-border-soft': 'rgba(76, 86, 106, 0.72)',
      '--cad-text-primary': '#ECEFF4',
      '--cad-text-body': '#D8DEE9',
      '--cad-text-muted': '#A3B1C6',
      '--cad-accent': '#88C0D0',
      '--cad-accent-hover': '#8FBCBB',
      '--cad-accent-fg': '#242933',
      '--cad-accent-soft': 'rgba(136, 192, 208, 0.18)',
      '--cad-measure-a': '#EBCB8B',
      '--cad-measure-a-fg': '#242933',
      '--cad-measure-b': '#88C0D0',
      '--cad-danger': '#BF616A',
      '--cad-scroll-thumb': 'rgba(76, 86, 106, 0.55)',
      '--cad-scroll-hover': 'rgba(136, 192, 208, 0.55)',
    },
    viewport: {
      darkBg: 0x242933,
      lightBg: 0xe5e9f0,
      darkGridMajor: 0x434c5e,
      darkGridMinor: 0x323846,
      lightGridMajor: 0x9aa5b8,
      lightGridMinor: 0xcbd2de,
      darkEdge: 0x1c2029,
      lightEdge: 0x4c566a,
      selectedEmissive: 0x5e81ac,
      xrayHex: 0x88c0d0,
      sectionFrameHex: 0x88c0d0,
      measureA: 0xebcb8b,
      measureB: 0x88c0d0,
      measureInactive: 0x7b88a1,
    },
  },
  {
    id: 'arctic',
    name: 'Arctic Paper',
    subtitle: 'Daylight studio off-white',
    defaultDarkStudio: false,
    swatches: ['#F4F6FA', '#3B6291', '#B45309'],
    cssVars: {
      '--cad-canvas': '#E5E9F0',
      '--cad-canvas-92': 'rgba(229, 233, 240, 0.92)',
      '--cad-panel': '#F4F6FA',
      '--cad-panel-95': 'rgba(244, 246, 250, 0.96)',
      '--cad-inset': '#EAEFF5',
      '--cad-inset-85': 'rgba(234, 239, 245, 0.9)',
      '--cad-hover': '#DCE3EC',
      '--cad-border': '#B8C4D4',
      '--cad-border-soft': 'rgba(184, 196, 212, 0.85)',
      '--cad-text-primary': '#1E293B',
      '--cad-text-body': '#334155',
      '--cad-text-muted': '#5A687A',
      '--cad-accent': '#3B6291',
      '--cad-accent-hover': '#2E5079',
      '--cad-accent-fg': '#FFFFFF',
      '--cad-accent-soft': 'rgba(59, 98, 145, 0.14)',
      '--cad-measure-a': '#B45309',
      '--cad-measure-a-fg': '#FFFFFF',
      '--cad-measure-b': '#0E7490',
      '--cad-danger': '#B91C1C',
      '--cad-scroll-thumb': 'rgba(148, 163, 184, 0.55)',
      '--cad-scroll-hover': 'rgba(59, 98, 145, 0.65)',
    },
    viewport: {
      darkBg: 0x242933,
      lightBg: 0xe8edf3,
      darkGridMajor: 0x434c5e,
      darkGridMinor: 0x323846,
      lightGridMajor: 0x9aa5b8,
      lightGridMinor: 0xcbd2de,
      darkEdge: 0x1c2029,
      lightEdge: 0x3b4859,
      selectedEmissive: 0x3b6291,
      xrayHex: 0x3b6291,
      sectionFrameHex: 0x3b6291,
      measureA: 0xd97706,
      measureB: 0x0891b2,
      measureInactive: 0x64748b,
    },
  },
  {
    id: 'graphite',
    name: 'Graphite Studio',
    subtitle: 'Neutral charcoal & warm brass',
    defaultDarkStudio: true,
    swatches: ['#1C1E22', '#E5A93C', '#67B7D1'],
    cssVars: {
      '--cad-canvas': '#1C1E22',
      '--cad-canvas-92': 'rgba(28, 30, 34, 0.92)',
      '--cad-panel': '#26292E',
      '--cad-panel-95': 'rgba(38, 41, 46, 0.96)',
      '--cad-inset': '#1E2024',
      '--cad-inset-85': 'rgba(30, 32, 36, 0.88)',
      '--cad-hover': '#32363D',
      '--cad-border': '#454A54',
      '--cad-border-soft': 'rgba(69, 74, 84, 0.78)',
      '--cad-text-primary': '#F3F4F6',
      '--cad-text-body': '#D1D5DB',
      '--cad-text-muted': '#9CA3AF',
      '--cad-accent': '#E5A93C',
      '--cad-accent-hover': '#EEBA5B',
      '--cad-accent-fg': '#1C1E22',
      '--cad-accent-soft': 'rgba(229, 169, 60, 0.16)',
      '--cad-measure-a': '#E5A93C',
      '--cad-measure-a-fg': '#1C1E22',
      '--cad-measure-b': '#67B7D1',
      '--cad-danger': '#E06C75',
      '--cad-scroll-thumb': 'rgba(90, 96, 108, 0.55)',
      '--cad-scroll-hover': 'rgba(229, 169, 60, 0.55)',
    },
    viewport: {
      darkBg: 0x181a1e,
      lightBg: 0xe7e8ea,
      darkGridMajor: 0x383c44,
      darkGridMinor: 0x26292f,
      lightGridMajor: 0x9ca3af,
      lightGridMinor: 0xd1d5db,
      darkEdge: 0x111316,
      lightEdge: 0x374151,
      selectedEmissive: 0xd99b26,
      xrayHex: 0x7ab8d9,
      sectionFrameHex: 0xe5a93c,
      measureA: 0xe5a93c,
      measureB: 0x67b7d1,
      measureInactive: 0x8b93a1,
    },
  },
];

export const CAD_THEMES: Record<ThemePaletteId, CadThemeDefinition> = {
  nordic: CAD_THEME_LIST[0],
  arctic: CAD_THEME_LIST[1],
  graphite: CAD_THEME_LIST[2],
};

export function applyCadThemeVars(themeId: ThemePaletteId): void {
  const def = CAD_THEMES[themeId] ?? CAD_THEMES.nordic;
  const root = document.documentElement;
  for (const [key, value] of Object.entries(def.cssVars)) {
    root.style.setProperty(key, value);
  }
}
