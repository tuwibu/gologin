import type { LucideIcon } from 'lucide-react';
import { Columns3, Grid2x2, LayoutGrid, Rows3 } from 'lucide-react';
import type { ArrangeOptions } from '../../../../../bindings/gologin/pkg/profile/models.js';

export interface ArrangeOption {
  id: string;
  /** i18n keys under `profiles.running.arrange.*`. */
  labelKey: string;
  descriptionKey: string;
  icon: LucideIcon;
  request: ArrangeOptions;
}

// cols/rows 0 = auto; monitor 0 = primary screen; gap in pixels.
export const ARRANGE_OPTIONS: ArrangeOption[] = [
  {
    id: 'grid',
    labelKey: 'profiles.running.arrange.gridLabel',
    descriptionKey: 'profiles.running.arrange.gridDescription',
    icon: LayoutGrid,
    request: { cols: 0, rows: 0, monitor: 0, gap: 0 },
  },
  {
    id: 'grid-gap',
    labelKey: 'profiles.running.arrange.gridGapLabel',
    descriptionKey: 'profiles.running.arrange.gridGapDescription',
    icon: Grid2x2,
    request: { cols: 0, rows: 0, monitor: 0, gap: 8 },
  },
  {
    id: 'row',
    labelKey: 'profiles.running.arrange.rowLabel',
    descriptionKey: 'profiles.running.arrange.rowDescription',
    icon: Columns3,
    request: { cols: 0, rows: 1, monitor: 0, gap: 0 },
  },
  {
    id: 'column',
    labelKey: 'profiles.running.arrange.columnLabel',
    descriptionKey: 'profiles.running.arrange.columnDescription',
    icon: Rows3,
    request: { cols: 1, rows: 0, monitor: 0, gap: 0 },
  },
];
