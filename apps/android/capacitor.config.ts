import type { CapacitorConfig } from "@capacitor/cli";

// Android shell for the SAME web codebase (DECISIONS #31). webDir points at the web build.
// Build order: (1) build apps/web (with VITE_API_BASE for the target API), (2) npx cap sync.
const config: CapacitorConfig = {
  appId: "com.tutoringplatform.app", // changeable — see DECISIONS #32
  appName: "منصة الدروس",
  webDir: "../web/dist",
  server: { androidScheme: "https" },
};

export default config;
