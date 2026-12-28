import {
  Activity, Award, BookOpen, Bot, Boxes, BrainCircuit, ClipboardCheck, Cpu, FileText, FlaskConical, Gauge, GraduationCap,
  HardDriveUpload, HeartPulse, LayoutDashboard, LifeBuoy, ListChecks, Network, Settings, ShieldCheck, SlidersHorizontal, TriangleAlert,
  Thermometer, Users, Video, Waves, Zap, type LucideIcon,
} from "lucide-react";

export interface NavItem {
  key: string;
  path: string;
  icon: LucideIcon;
  permission?: string;
  anyOf?: string[];
}

export const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "monitor",
    items: [
      { key: "dashboard", path: "/dashboard", icon: LayoutDashboard },
      { key: "live", path: "/live", icon: HeartPulse },
      { key: "oscilloscope", path: "/oscilloscope", icon: Waves },
      { key: "analytics", path: "/analytics", icon: Activity },
    ],
  },
  {
    group: "learn",
    items: [
      { key: "experiments", path: "/experiments", icon: FlaskConical },
      { key: "anatomy", path: "/anatomy", icon: BrainCircuit },
      { key: "simulation", path: "/simulation", icon: SlidersHorizontal },
      { key: "faults", path: "/faults", icon: TriangleAlert },
      { key: "assistant", path: "/assistant", icon: Bot },
      { key: "learning", path: "/learning", icon: GraduationCap },
      { key: "quizzes", path: "/quizzes", icon: ListChecks },
      { key: "achievements", path: "/achievements", icon: Award },
    ],
  },
  {
    group: "lab",
    items: [
      { key: "temperature", path: "/lab/temperature", icon: Thermometer },
      { key: "biosignals", path: "/lab/biosignals", icon: Zap },
      { key: "firmware", path: "/firmware", icon: HardDriveUpload, permission: "firmware.flash" },
      { key: "devices", path: "/devices", icon: Cpu },
      { key: "twin", path: "/twin", icon: Network },
      { key: "calibration", path: "/calibration", icon: Gauge },
      { key: "recordings", path: "/recordings", icon: Video },
      { key: "reports", path: "/reports", icon: FileText },
      { key: "compliance", path: "/compliance", icon: ClipboardCheck },
    ],
  },
  {
    group: "manage",
    items: [
      { key: "faculty", path: "/faculty", icon: Users, permission: "students.review" },
      { key: "admin", path: "/admin", icon: ShieldCheck, anyOf: ["users.manage", "audit.read"] },
    ],
  },
  {
    group: "help",
    items: [
      { key: "docs", path: "/docs", icon: BookOpen },
      { key: "settings", path: "/settings", icon: Settings },
    ],
  },
];

export const BRAND_ICONS = { Boxes, LifeBuoy };
