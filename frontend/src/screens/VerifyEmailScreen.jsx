import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { verifySignupCode, resendSignupCode } from "@/services/authService";
import { APP_NAME } from "@/utils/constants";

/** After sign up: type the code that was emailed to finish creating the account. */
export default function VerifyEmailScreen() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState(params.get("email") || "");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const verify = async (e) => {
    e?.preventDefault();
    if (!email.trim()) return toast.error("Enter your email");
    if (code.trim().length < 6) return toast.error("Enter the code from your email");
    try {
      setLoading(true);
      await verifySignupCode(email.trim(), code);
      toast.success("Email confirmed. Welcome!");
      navigate("/home", { replace: true });
    } catch (err) {
      toast.error(err.message || "That code is wrong or has expired");
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    if (!email.trim()) return toast.error("Enter your email first");
    try {
      await resendSignupCode(email.trim());
      toast.success("A new code is on its way");
      setCooldown(60);
    } catch (err) {
      toast.error(err.message || "Could not send a new code");
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <form onSubmit={verify} className="w-full max-w-md p-8 bg-white rounded-lg shadow-md space-y-4" data-testid="verify-email-form">
        <h1 className="text-2xl font-bold text-center">Check your email</h1>
        <p className="text-sm text-gray-600 text-center">We sent a code to {email || "your email"}. Enter it below to finish creating your {APP_NAME} account.</p>
        {!params.get("email") && <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Your email" />}
        <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\s/g, ""))} placeholder="Code" inputMode="numeric" autoComplete="one-time-code" maxLength={10} className="text-center text-xl tracking-widest" data-testid="verify-email-code" />
        <Button type="submit" className="w-full" disabled={loading}>{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Verify and continue"}</Button>
        <div className="flex justify-between text-sm">
          <button type="button" className="text-purple-700 underline disabled:opacity-50 disabled:no-underline" onClick={resend} disabled={cooldown > 0}>{cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}</button>
          <button type="button" className="text-gray-600 underline" onClick={() => navigate("/login")}>Back to login</button>
        </div>
      </form>
    </div>
  );
}
