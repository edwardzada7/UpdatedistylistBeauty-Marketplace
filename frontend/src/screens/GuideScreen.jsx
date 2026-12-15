import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ArrowLeft } from "lucide-react";
import Footer from "@/components/Footer";

const CLIENT = [
  ["Find a provider", "Use Search or the home page. Filter by service, area and rating. Open a profile to see photos, reviews, prices and opening days."],
  ["Book a time", "Pick a service, a date and a time, then choose home service or visiting the provider. Times are Nigeria time."],
  ["Pay safely", "Pay from your wallet or by card or bank transfer. Your money is held safely and only released to the provider when your session is done."],
  ["Check in and complete", "When it is time, tap Check in on your booking. The provider then starts the session and marks it complete. Rate your experience afterwards."],
  ["Change of plans", "Open the booking to reschedule or cancel. Refunds follow the refund policy. If something went wrong, contact support."],
  ["Stay safe", "Share check-in updates with someone you trust. Use the SOS button if you ever feel unsafe. Report or block anyone who behaves badly."],
  ["Shop and events", "Buy beauty and lifestyle products in Shop and get tickets for events. Your tickets and orders are saved in your account."],
];

const PROVIDER = [
  ["Set up your profile", "You choose Independent Professional or Business when you sign up, and it cannot be changed later. Independent Professionals work under their own name; Businesses are salons, spas, studios and companies. Add a photo, your bio and your area, then follow the setup checklist on your dashboard."],
  ["Add your services", "Pick your categories and add each service with a price and how long it takes. Clients can only book what you list."],
  ["Set your opening days", "Choose the days and hours you work, and your travel range if you do home service."],
  ["Show your work", "Upload portfolio photos. Profiles with real work photos get more bookings."],
  ["Run your day", "Your dashboard shows today's queue. Check in opens at the start time. Start the session when the client arrives, then complete it."],
  ["Get paid", "Earnings reach your wallet after a completed session. iStylist takes a 7% commission per booking. Withdrawals to your bank cost ₦100."],
  ["Grow", "Promote your profile, a service, a product or a post to reach more clients. Post to the feed and sell products or host events."],
];

const CREATOR = [
  ["Sign up as a Content Creator", "Choose Content Creator when you sign up. It has its own dashboard, and the type cannot be changed later."],
  ["Build your media kit", "Add your niche, Instagram, TikTok and YouTube links, follower counts and portfolio links. Clients see it on your profile."],
  ["Add your packages", "From the Content Creators category add videos, product photography, event coverage, brand promotion, video editing or monthly social content, with your own prices."],
  ["Set your workload", "Packages do not block your calendar. Set a turnaround time and the most projects you can have open at once. Event coverage books a real time slot."],
  ["Deliver and get approved", "The client sends a brief when they book. Submit links to the finished work. They approve it or ask for changes (two revisions are included), and your payment is released when they approve."],
  ["Get paid and sell", "Earnings reach your wallet and you can withdraw to your bank after KYC. You can also list products in Shop."],
];

export default function GuideScreen() {
  const navigate = useNavigate();
  const [tab, setTab] = useState("client");
  const steps = tab === "client" ? CLIENT : tab === "creator" ? CREATOR : PROVIDER;
  return (
    <div className="min-h-screen bg-gray-50">
      <div className="container mx-auto max-w-2xl px-4 py-6">
        <Button variant="ghost" onClick={() => navigate(-1)} className="mb-2">
          <ArrowLeft className="h-4 w-4 mr-1" /> Back
        </Button>
        <h1 className="text-2xl font-bold mb-4" data-testid="guide-title">How iStylist works</h1>
        <div className="flex flex-wrap gap-2 mb-4">
          <Button variant={tab === "client" ? "default" : "outline"} onClick={() => setTab("client")}>For clients</Button>
          <Button variant={tab === "provider" ? "default" : "outline"} onClick={() => setTab("provider")}>For providers</Button>
          <Button variant={tab === "creator" ? "default" : "outline"} onClick={() => setTab("creator")}>For creators</Button>
        </div>
        <div className="space-y-3">
          {steps.map(([title, body], i) => (
            <Card key={title}>
              <CardContent className="p-4">
                <p className="font-semibold">{i + 1}. {title}</p>
                <p className="text-sm text-gray-600 mt-1">{body}</p>
              </CardContent>
            </Card>
          ))}
        </div>
        <p className="mt-6 text-center text-sm">
          Still stuck? <Link to="/support" className="text-purple-600 underline">Contact support</Link>
        </p>
      </div>
      <Footer />
    </div>
  );
}
