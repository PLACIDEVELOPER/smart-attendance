# UniTrack

Real-time hybrid **dual-verification** attendance and monitoring system.

A student's physical identity (**RFID card**) and digital identity (**authenticated account**)
must both match inside a **teacher-activated session** before attendance is accepted.

## Stack
- React 18 + Vite
- Plain CSS (no Tailwind)
- Firebase-shaped service layer (swap for real Firebase later)
- ESP32 / MFRC522 RFID bridge interface

## Quick start
```bash
npm install
npm run dev
```

## Demo accounts (password: `demo1234`)
| Role    | Email                |
|---------|----------------------|
| Teacher | teacher@demo.edu     |
| Student | student@demo.edu     |
| Parent  | parent@demo.edu      |

## Demo RFID UIDs
`A4:B2:C9:21` · `B7:C1:D4:88` · `C3:E9:A2:47`

## Demo class registration code
`SE301A`

## Project structure
```
src/
├── services/        # DB, auth, notifications, hardware bridge, attendance core
├── context/         # React contexts (DB, Auth, Toast)
├── components/      # Shared UI + AppLayout + ProtectedRoute
├── pages/           # Public, teacher, student, parent pages
├── utils/           # Formatting helpers
└── styles/          # Design system (global.css)
```