import { useCallback, useEffect, useState } from "react";
import ScreenshotGallery from "@/components/ScreenshotGallery";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Shield, LogOut, RefreshCcw, MessageSquare, Search, Loader2, Mail, User } from "lucide-react";
import { toast } from "sonner";
import { supportAPI } from "@/services/api";
import { timeAgoShort } from "@/utils/timeAgo";
import { ADMIN_KEY_STORAGE } from "@/constants/adminAuth";
import { KV, Section, PersonBlock, naira } from "@/components/AdminDetailBits";
import { useAuth } from "@/contexts/AuthContext";

/**
 * AdminSupportDashboardScreen - Phase 9 Support Ticket Management
 * 
 * Manage support tickets with tabs: Open, Pending, Resolved, Closed
 * Admin can reply, add notes, and change status
 */
export default function AdminSupportDashboardScreen() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [adminKey, setAdminKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [tickets, setTickets] = useState([]);
  const [filteredTickets, setFilteredTickets] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [activeTab, setActiveTab] = useState("open");

  const [selectedTicket, setSelectedTicket] = useState(null);
  const [replyDialogOpen, setReplyDialogOpen] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [adminNotes, setAdminNotes] = useState("");
  const [newStatus, setNewStatus] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [details, setDetails] = useState(null);

  useEffect(() => {
    const k = sessionStorage.getItem(ADMIN_KEY_STORAGE);
    if (!k) {
      navigate("/admin", { replace: true });
      return;
    }
    setAdminKey(k);
  }, [navigate]);

  const handleUnauthorized = useCallback(() => {
    sessionStorage.removeItem(ADMIN_KEY_STORAGE);
    toast.error("Session expired");
    navigate("/admin", { replace: true });
  }, [navigate]);

  const loadTickets = useCallback(
    async (key, status = null) => {
      if (!key) return;
      try {
        setRefreshing(true);
        const resp = await supportAPI.adminList(key, status);
        setTickets(resp.data?.tickets || []);
        setFilteredTickets(resp.data?.tickets || []);
      } catch (e) {
        if (e?.response?.status === 401) {
          handleUnauthorized();
        } else {
          toast.error("Failed to load tickets");
        }
      } finally {
        setRefreshing(false);
        setLoading(false);
      }
    },
    [handleUnauthorized]
  );

  useEffect(() => {
    if (adminKey) {
      // Load based on active tab
      const statusMap = {
        open: "open",
        pending: "pending",
        resolved: "resolved",
        closed: "closed",
      };
      loadTickets(adminKey, statusMap[activeTab] || null);
    }
  }, [adminKey, activeTab, loadTickets]);

  // Search filter
  useEffect(() => {
    if (!searchTerm) {
      setFilteredTickets(tickets);
    } else {
      const term = searchTerm.toLowerCase();
      setFilteredTickets(
        tickets.filter(
          (t) =>
            t.subject?.toLowerCase().includes(term) ||
            t.email?.toLowerCase().includes(term) ||
            t.name?.toLowerCase().includes(term) ||
            t.category?.toLowerCase().includes(term)
        )
      );
    }
  }, [searchTerm, tickets]);

  const handleOpenReplyDialog = useCallback((ticket) => {
    setSelectedTicket(ticket);
    setReplyText(ticket.admin_reply || "");
    setAdminNotes(ticket.admin_notes || "");
    setNewStatus(ticket.status);
    setDetails(null);
    setReplyDialogOpen(true);
    supportAPI.adminDetails(sessionStorage.getItem(ADMIN_KEY_STORAGE) || "", ticket.id)
      .then((res) => setDetails(res.data))
      .catch(() => setDetails({ failed: true }));
  }, []);

  const handleSubmitReply = useCallback(async () => {
    // Admins sign in with the admin key, so there is usually no account to read an id from. That check
    // used to stop the button silently; it is not needed.
    if (!selectedTicket) return;
    const statusChanged = newStatus !== selectedTicket.status;
    if (!statusChanged && !replyText.trim() && !adminNotes.trim()) {
      toast.info("Nothing to update yet: change the status or write a reply or note.");
      return;
    }

    try {
      setSubmitting(true);
      const payload = {
        status: newStatus !== selectedTicket.status ? newStatus : undefined,
        admin_reply: replyText || undefined,
        admin_notes: adminNotes || undefined,
      };

      await supportAPI.adminUpdate(adminKey, selectedTicket.id, user?.auth_id || "", payload);
      toast.success("Ticket updated successfully");
      setReplyDialogOpen(false);
      loadTickets(adminKey, activeTab === "all" ? null : activeTab);
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Failed to update ticket");
    } finally {
      setSubmitting(false);
    }
  }, [selectedTicket, user, adminKey, replyText, adminNotes, newStatus, activeTab, loadTickets]);

  const statusBadge = (status) => {
    const variants = {
      open: "bg-blue-100 text-blue-800",
      pending: "bg-yellow-100 text-yellow-800",
      resolved: "bg-green-100 text-green-800",
      closed: "bg-gray-100 text-gray-800",
    };
    return (
      <Badge className={variants[status] || "bg-gray-100 text-gray-800"}>
        {status}
      </Badge>
    );
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-purple-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-2 py-3 sm:py-0 sm:h-16">
            <div className="flex items-center gap-3 min-w-0">
              <Shield className="h-6 w-6 text-purple-600 shrink-0" />
              <div>
                <h1 className="text-lg sm:text-xl font-bold text-gray-900">Support Tickets</h1>
                <p className="text-xs text-gray-500">{filteredTickets.length} tickets</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => loadTickets(adminKey, activeTab === "all" ? null : activeTab)}
                disabled={refreshing}
              >
                <RefreshCcw className={`h-4 w-4 mr-1 ${refreshing ? "animate-spin" : ""}`} />
                Refresh
              </Button>
              <Button variant="outline" size="sm" onClick={() => navigate("/admin/dashboard")}>
                Dashboard
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  sessionStorage.removeItem(ADMIN_KEY_STORAGE);
                  navigate("/admin");
                }}
              >
                <LogOut className="h-4 w-4 mr-1" />
                Logout
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-8">
        {/* Search */}
        <div className="mb-6">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
            <Input
              placeholder="Search by subject, email, name, or category..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10"
            />
          </div>
        </div>

        {/* Tabs */}
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="mb-6 grid w-full h-auto grid-cols-2 sm:grid-cols-4 gap-1">
            <TabsTrigger value="open">Open</TabsTrigger>
            <TabsTrigger value="pending">Pending</TabsTrigger>
            <TabsTrigger value="resolved">Resolved</TabsTrigger>
            <TabsTrigger value="closed">Closed</TabsTrigger>
          </TabsList>

          <TabsContent value={activeTab}>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  {activeTab.charAt(0).toUpperCase() + activeTab.slice(1)} Tickets
                </CardTitle>
              </CardHeader>
              <CardContent>
                {filteredTickets.length === 0 ? (
                  <p className="text-sm text-gray-500 py-8 text-center">No tickets found.</p>
                ) : (
                  <div className="space-y-4">
                    {filteredTickets.map((ticket) => (
                      <div
                        key={ticket.id}
                        className="border border-gray-200 rounded-lg p-4 hover:bg-gray-50 cursor-pointer"
                        onClick={() => handleOpenReplyDialog(ticket)}
                      >
                        <div className="flex flex-col-reverse sm:flex-row sm:items-start sm:justify-between gap-2 mb-2">
                          <div className="flex-1 min-w-0">
                            <h3 className="font-medium text-gray-900 break-words">{ticket.subject}</h3>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs text-gray-500 mt-1 break-all">
                              <span className="flex items-center">
                                <Mail className="h-3 w-3 mr-1" />
                                {ticket.email}
                              </span>
                              {ticket.name && (
                                <span className="flex items-center">
                                  <User className="h-3 w-3 mr-1" />
                                  {ticket.name}
                                </span>
                              )}
                              <span>{ticket.category}</span>
                              <span>{timeAgoShort(ticket.created_at)}</span>
                            </div>
                          </div>
                          {statusBadge(ticket.status)}
                        </div>
                        <p className="text-sm text-gray-600 line-clamp-2 break-words">{ticket.message}</p>
                        {ticket.admin_reply && (
                          <div className="mt-3 pt-3 border-t border-gray-200">
                            <p className="text-xs font-medium text-purple-600 mb-1">Admin Reply:</p>
                            <p className="text-sm text-gray-700 line-clamp-1">{ticket.admin_reply}</p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      {/* Reply Dialog */}
      <Dialog open={replyDialogOpen} onOpenChange={setReplyDialogOpen}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-2xl max-h-[90vh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Support Ticket #{selectedTicket?.id}</DialogTitle>
          </DialogHeader>
          
          {selectedTicket && (
            <div className="space-y-4">
              {/* Ticket Details */}
              <div className="bg-gray-50 p-4 rounded-lg space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-medium text-gray-900 break-words">{selectedTicket.subject}</h4>
                  {statusBadge(selectedTicket.status)}
                </div>
                <div className="text-sm text-gray-600">
                  <p><strong>From:</strong> {selectedTicket.name || "Anonymous"} ({selectedTicket.email})</p>
                  <p><strong>Category:</strong> {selectedTicket.category}</p>
                  <p><strong>Submitted:</strong> {new Date(selectedTicket.created_at).toLocaleString()}</p>
                </div>
                <div className="pt-2 border-t border-gray-200">
                  <p className="text-sm text-gray-700 break-words whitespace-pre-wrap">{selectedTicket.message}</p>
                  <ScreenshotGallery urls={selectedTicket.attachment_urls} />
                </div>
              </div>

              {!details && <p className="text-xs text-gray-500">Loading the writer and related details…</p>}
              {details?.failed && <p className="text-xs text-red-600">Could not load the extra details.</p>}
              {details && !details.failed && (
                <div className="space-y-3">
                  <PersonBlock title="Written by" p={details.writer || (selectedTicket.user_auth_id ? null : { name: `${selectedTicket.name || "Guest"} (not logged in)`, email: selectedTicket.email })} />
                  {details.earlier_tickets?.length > 0 && (
                    <Section title={`Their other tickets (${details.earlier_tickets.length})`}>
                      {details.earlier_tickets.map((e) => <KV key={e.id} label={`#${e.id}`}>{e.subject} · {e.status}</KV>)}
                    </Section>
                  )}
                  {details.related?.shop_order && (() => {
                    const { order, items, buyer } = details.related.shop_order;
                    return (
                      <>
                        <Section title={`Shop order #${order.id}`}>
                          <KV label="Status">{order.status}</KV>
                          <KV label="Total">{naira(order.total_amount)}</KV>
                          <KV label="Placed">{order.created_at ? new Date(order.created_at).toLocaleString() : null}</KV>
                          <KV label="Ship to">{typeof order.shipping_address === "string" ? order.shipping_address : order.shipping_address ? JSON.stringify(order.shipping_address) : null}</KV>
                          <KV label="Refund reason">{order.refund_reason}</KV>
                          <KV label="Seller declined">{order.refund_decline_reason}</KV>
                          <KV label="Buyer note">{order.refund_escalation_note}</KV>
                          {items.map((i) => <KV key={i.id} label="Item">{i.product_name || `Product #${i.product_id}`} × {i.quantity} · {naira(i.total_price)} · seller: {i.seller}</KV>)}
                        </Section>
                        <PersonBlock title="Buyer" p={buyer} />
                      </>
                    );
                  })()}
                  {details.related?.booking && (
                    <>
                      <Section title={`Booking #${details.related.booking.booking.id}`}>
                        <KV label="Status">{details.related.booking.booking.status}</KV>
                        <KV label="Date">{details.related.booking.booking.booking_date || details.related.booking.booking.start_time}</KV>
                        <KV label="Amount">{naira(details.related.booking.booking.total_amount || details.related.booking.booking.amount)}</KV>
                      </Section>
                      <PersonBlock title="Customer" p={details.related.booking.customer} />
                      <PersonBlock title="Provider" p={details.related.booking.provider} />
                    </>
                  )}
                </div>
              )}

              {/* Status */}
              <div>
                <Label>Status</Label>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value)}
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-md"
                >
                  <option value="open">Open</option>
                  <option value="pending">Pending</option>
                  <option value="resolved">Resolved</option>
                  <option value="closed">Closed</option>
                </select>
              </div>

              {/* Admin Reply */}
              <div>
                <Label>Reply to Customer</Label>
                <Textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Type your reply here... (will be sent via email)"
                  className="mt-1"
                  rows={6}
                />
              </div>

              {/* Admin Notes */}
              <div>
                <Label>Internal Notes (not visible to customer)</Label>
                <Textarea
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  placeholder="Add internal notes..."
                  className="mt-1"
                  rows={3}
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setReplyDialogOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={handleSubmitReply} disabled={submitting}>
              {submitting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <MessageSquare className="h-4 w-4 mr-2" />}
              Update Ticket
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
