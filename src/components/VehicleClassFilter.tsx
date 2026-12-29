import { Filter } from 'lucide-react';
import type { VehicleType } from '../types/traffic';

export const ALL_VEHICLE_CLASSES: VehicleType[] = [
  'car',
  'bus',
  'truck',
  'motorcycle',
  'bicycle',
];

export const VEHICLE_CLASS_META: Record<
  VehicleType,
  { label: string; plural: string; color: string; bgTint: string; borderActive: string }
> = {
  car: {
    label: 'Car',
    plural: 'Cars',
    color: '#38bdf8',
    bgTint: 'rgba(56, 189, 248, 0.14)',
    borderActive: 'rgba(56, 189, 248, 0.55)',
  },
  bus: {
    label: 'Bus',
    plural: 'Buses',
    color: '#06b6d4',
    bgTint: 'rgba(6, 182, 212, 0.14)',
    borderActive: 'rgba(6, 182, 212, 0.55)',
  },
  truck: {
    label: 'Truck',
    plural: 'Trucks',
    color: '#f59e0b',
    bgTint: 'rgba(245, 158, 11, 0.14)',
    borderActive: 'rgba(245, 158, 11, 0.55)',
  },
  motorcycle: {
    label: 'Motorcycle',
    plural: 'Motorcycles',
    color: '#a78bfa',
    bgTint: 'rgba(167, 139, 250, 0.16)',
    borderActive: 'rgba(167, 139, 250, 0.55)',
  },
  bicycle: {
    label: 'Bicycle',
    plural: 'Bicycles',
    color: '#10b981',
    bgTint: 'rgba(16, 185, 129, 0.14)',
    borderActive: 'rgba(16, 185, 129, 0.55)',
  },
};

interface VehicleClassFilterProps {
  selected: VehicleType[];
  onChange: (next: VehicleType[]) => void;
  counts?: Partial<Record<VehicleType, number>>;
  label?: string;
  compact?: boolean;
}

export default function VehicleClassFilter({
  selected,
  onChange,
  counts,
  label = 'Vehicle classes',
  compact = false,
}: VehicleClassFilterProps) {
  const allSelected = selected.length === ALL_VEHICLE_CLASSES.length;
  const noneSelected = selected.length === 0;

  const toggleClass = (cls: VehicleType) => {
    if (selected.includes(cls)) {
      onChange(selected.filter((c) => c !== cls));
    } else {
      const next = ALL_VEHICLE_CLASSES.filter(
        (c) => c === cls || selected.includes(c)
      );
      onChange(next);
    }
  };

  const handleToggleAll = () => {
    if (allSelected) {
      onChange([]);
    } else {
      onChange([...ALL_VEHICLE_CLASSES]);
    }
  };

  return (
    <div
      role="group"
      aria-label={`Filter detections by ${label.toLowerCase()}`}
      className={`flex flex-wrap items-center gap-2 ${compact ? '' : 'rounded-lg bg-[#060d1f] border border-slate-700/50 px-3 py-2'}`}
    >
      <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400 mr-1 whitespace-nowrap shrink-0">
        <Filter className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
        <span>{label}</span>
      </div>

      <button
        type="button"
        aria-pressed={allSelected}
        onClick={handleToggleAll}
        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          allSelected
            ? 'border-cyan-500/55 bg-cyan-500/15 text-cyan-200'
            : 'border-slate-700/60 bg-[#0b152b] text-slate-400 hover:text-white hover:border-slate-500'
        }`}
      >
        All
      </button>

      <div className="flex flex-wrap items-center gap-1.5">
        {ALL_VEHICLE_CLASSES.map((cls) => {
          const meta = VEHICLE_CLASS_META[cls];
          const isActive = selected.includes(cls);
          const count = counts?.[cls];

          return (
            <button
              key={cls}
              type="button"
              aria-pressed={isActive}
              onClick={() => toggleClass(cls)}
              style={
                isActive
                  ? {
                      backgroundColor: meta.bgTint,
                      borderColor: meta.borderActive,
                    }
                  : undefined
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'text-white'
                  : 'border-slate-800 bg-[#0b152b]/60 text-slate-500 hover:text-slate-200 hover:border-slate-600'
              }`}
            >
              <span
                className="w-2 h-2 rounded-xs shrink-0 transition-opacity"
                style={{
                  backgroundColor: meta.color,
                  opacity: isActive ? 1 : 0.35,
                }}
                aria-hidden="true"
              />
              <span>{meta.plural}</span>
              {typeof count === 'number' && (
                <span
                  className={`font-mono text-[11px] tabular-nums ml-0.5 ${
                    isActive ? 'text-slate-200' : 'text-slate-600'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {!allSelected && (
        <button
          type="button"
          onClick={() => onChange([...ALL_VEHICLE_CLASSES])}
          className="ml-auto text-[11px] font-medium text-cyan-300 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {noneSelected ? 'Show all classes' : 'Reset'}
        </button>
      )}
    </div>
  );
}
