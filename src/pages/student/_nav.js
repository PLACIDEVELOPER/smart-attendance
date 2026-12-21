import {
  LayoutDashboard, School, ClipboardList, User, Award,
} from 'lucide-react';

export const studentNav = [
  { label: 'Main', items: [
    { to: '/student',            label: 'Dashboard',  icon: LayoutDashboard, end: true },
    { to: '/student/classes',    label: 'My Classes', icon: School },
    { to: '/student/attendance', label: 'Attendance', icon: ClipboardList },
    { to: '/student/marks',      label: 'Marks',      icon: Award },
  ]},
  { label: 'Account', items: [
    { to: '/student/profile', label: 'Profile', icon: User },
  ]},
];