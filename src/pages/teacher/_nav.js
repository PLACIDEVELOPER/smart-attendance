import {
  LayoutDashboard, School, GraduationCap, Award,
  Radio, ClipboardList, BarChart3,
  Bell, User, Settings,
} from 'lucide-react';

export const teacherNav = [
  { label: 'Main', items: [
    { to: '/teacher',          label: 'Dashboard',  icon: LayoutDashboard, end: true },
    { to: '/teacher/classes',  label: 'My Classes', icon: School },
    { to: '/teacher/students', label: 'Students',   icon: GraduationCap },
    { to: '/teacher/marks',    label: 'Marks',      icon: Award },
  ]},
  { label: 'Attendance', items: [
    { to: '/teacher/sessions',  label: 'Attendance Sessions', icon: Radio },
    { to: '/teacher/records',   label: 'Attendance Records',  icon: ClipboardList },
    { to: '/teacher/analytics', label: 'Analytics',           icon: BarChart3 },
  ]},
  { label: 'Account', items: [
    { to: '/teacher/notifications', label: 'Notifications', icon: Bell },
    { to: '/teacher/profile',       label: 'Profile',       icon: User },
    { to: '/teacher/settings',      label: 'Settings',      icon: Settings },
  ]},
];