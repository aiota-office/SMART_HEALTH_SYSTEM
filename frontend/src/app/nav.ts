import {
  Activity, Award, BookOpen, Bot, Boxes, BrainCircuit, ClipboardCheck, Cpu, FileText, FlaskConical, Gauge, GraduationCap,
  HardDriveUpload, HeartPulse, House, LayoutDashboard, LifeBuoy, ListChecks, Microscope, ScanHeart, Settings, ShieldCheck,
  SlidersHorizontal, TriangleAlert, Thermometer, Users, Video, Waves, Wrench, Zap, ChartLine, type LucideIcon,
} from "lucide-react";

export interface NavItem {
  key: string;
  path: string;
  icon: LucideIcon;
  permission?: string;
  anyOf?: string[];
}

export interface NavGroup {
  group: string;
  icon: LucideIcon;
  items: NavItem[];
}

/** Always visible at the top of the sidebar. */
export const PINNED: NavItem[] = [
  { key: "home", path: "/home", icon: House },
  { key: "dashboard", path: "/dashboard", icon: LayoutDashboard },
  { key: "live", path: "/live", icon: HeartPulse },
  { key: "twin", path: "/twin", icon: ScanHeart },
];

/** Folding groups: only the open ones show their pages, so the sidebar stays short. */
export const NAV: NavGroup[] = [
  {
    group: "lab",
    icon: Microscope,
    items: [
      { key: "biosignals", path: "/lab/biosignals", icon: Zap },
      { key: "temperature", path: "/lab/temperature", icon: Thermometer },
      { key: "devices", path: "/devices", icon: Cpu },
      { key: "firmware", path: "/firmware", icon: HardDriveUpload, permission: "firmware.flash" },
      { key: "calibration", path: "/calibration", icon: Gauge },
    ],
  },
  {
    group: "analyze",
    icon: ChartLine,
    items: [
      { key: "oscilloscope", path: "/oscilloscope", icon: Waves },
      { key: "analytics", path: "/analytics", icon: Activity },
      { key: "recordings", path: "/recordings", icon: Video },
      { key: "reports", path: "/reports", icon: FileText },
    ],
  },
  {
    group: "learn",
    icon: GraduationCap,
    items: [
      { key: "experiments", path: "/experiments", icon: FlaskConical },
      { key: "anatomy", path: "/anatomy", icon: BrainCircuit },
      { key: "simulation", path: "/simulation", icon: SlidersHorizontal },
      { key: "faults", path: "/faults", icon: TriangleAlert },
      { key: "learning", path: "/learning", icon: BookOpen },
      { key: "quizzes", path: "/quizzes", icon: ListChecks },
      { key: "achievements", path: "/achievements", icon: Award },
      { key: "assistant", path: "/assistant", icon: Bot },
    ],
  },
  {
    group: "manage",
    icon: Wrench,
    items: [
      { key: "faculty", path: "/faculty", icon: Users, permission: "students.review" },
      { key: "admin", path: "/admin", icon: ShieldCheck, anyOf: ["users.manage", "audit.read"] },
      { key: "compliance", path: "/compliance", icon: ClipboardCheck },
    ],
  },
];

/** Small links at the foot of the sidebar. */
export const FOOTER: NavItem[] = [
  { key: "docs", path: "/docs", icon: LifeBuoy },
  { key: "settings", path: "/settings", icon: Settings },
];

export const BRAND_ICONS = { Boxes, LifeBuoy };
