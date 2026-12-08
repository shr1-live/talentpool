---
description: Add an API endpoint end to end (DTO, handler, Angular service, docs)
argument-hint: <METHOD> <path> <purpose>
---

Add this endpoint: $ARGUMENTS

1. DTOs in `backend/src/TalentPool.Api/Contracts/Dtos.cs`.
2. Handler in `Endpoints/MeEndpoints.cs` (signed-in person) or `Endpoints/SalesEndpoints.cs` (sales only). Async, `CancellationToken`, `AsNoTracking()` for reads, clear error messages.
3. Matching interfaces in `frontend/src/app/core/models.ts` and a method in `core/api.service.ts`.
4. Document it in `docs/API.md` (method, path, role, request, response, errors).
5. If it has logic worth testing, add an xUnit test.
6. Run `/check`.
