# ars2fa

## 문서

- [발신 ARS 인증 API 신청 사이트 설계문서](./설계문서/README.md)
- [다른 앱에 휴대폰 번호 인증 적용하기: 가입 중·가입 후 가이드](./docs/integrations/phone-verification/README.md)
- [다른 앱 개발 AI에 전달할 적용 프롬프트](./docs/integrations/phone-verification/PROMPT.md)

## MVP 코드 구조

```text
apps/
  backend/   NestJS + TypeScript + PostgreSQL + Prisma + Redis + BullMQ
  frontend/  React + TypeScript + Vite + React Router + TanStack Query + Zustand
```

## 로컬 실행

Windows 11에서 처음 실행하는 경우 아래 문서를 먼저 참고하세요.

- [Windows 11 로컬 PC 실행/테스트 가이드](./설계문서/12_Windows11_로컬PC_실행_테스트_가이드.md)

```bash
cp .env.example .env
npm install
docker compose up -d postgres redis
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed -w @ars2fa/backend
npm run backend:dev
npm run frontend:dev
```

- 사용자 포털: http://localhost:5173
- 관리자 콘솔: http://localhost:5173/admin
- Backend API: http://localhost:3000
- Swagger: http://localhost:3000/api-docs

기본 관리자 계정은 `.env`의 `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` 값을 사용한다.
