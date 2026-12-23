# Build and run the API. Used by Render (render.yaml) and docker-compose.
FROM mcr.microsoft.com/dotnet/sdk:11.0 AS build
WORKDIR /src
COPY src/TalentPool.Api/TalentPool.Api.csproj src/TalentPool.Api/
RUN dotnet restore src/TalentPool.Api/TalentPool.Api.csproj
COPY src/ src/
RUN dotnet publish src/TalentPool.Api/TalentPool.Api.csproj -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app .
ENV ASPNETCORE_ENVIRONMENT=Production
# Render sets $PORT; Program.cs binds to it. 8080 is the local default.
ENV PORT=8080
EXPOSE 8080
# Not root: the image ships an unprivileged user for this.
USER $APP_UID
ENTRYPOINT ["dotnet", "TalentPool.Api.dll"]
