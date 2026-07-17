import { Suspense } from "react";
import { AuthForm } from "./auth-form";

export default function AuthPage() {
  return <main className="auth-page"><Suspense><AuthForm /></Suspense></main>;
}
