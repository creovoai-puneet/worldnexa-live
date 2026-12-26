import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { createOrSendMessage, createReview, submitReport } from '../lib/dataService';
import type { MessageThread, ReportItem, Review } from '../lib/types';

export interface ModalAction {
  mode: 'message' | 'review' | 'report';
  targetType: ReportItem['targetType'];
  targetId: string;
  targetTitle: string;
  recipientId?: string;
  recipientName?: string;
  reviewTargetType?: Review['targetType'];
  threadType?: MessageThread['relatedType'];
}

export function ReviewAndReportModal({ action, onClose }: { action: ModalAction | null; onClose: () => void }) {
  const { user, profile, notify, navigate } = useApp();
  const [body, setBody] = useState('');
  const [rating, setRating] = useState(5);
  const [reason, setReason] = useState<ReportItem['reason']>('spam');
  const [saving, setSaving] = useState(false);

  if (!action) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      notify('Please sign in first to continue.', 'info');
      onClose();
      navigate('/auth');
      return;
    }
    const senderName = profile?.displayName || user.displayName || 'WORLDNEXA Member';
    setSaving(true);
    try {
      if (action.mode === 'message') {
        if (!action.recipientId || action.recipientId === user.uid) {
          notify('You cannot send a message to your own listing.', 'error');
          setSaving(false);
          return;
        }
        await createOrSendMessage(
          user.uid,
          senderName,
          action.recipientId,
          action.recipientName || 'Counterparty',
          `Inquiry: ${action.targetTitle}`,
          action.threadType || 'general',
          action.targetId,
          body
        );
        notify('Message sent. View replies inside your Workspace inbox.', 'success');
      } else if (action.mode === 'review') {
        await createReview(user.uid, senderName, {
          targetType: action.reviewTargetType || 'product',
          targetId: action.targetId,
          rating,
          comment: body,
        });
        notify('Your review has been published.', 'success');
      } else if (action.mode === 'report') {
        await submitReport(user.uid, {
          targetType: action.targetType,
          targetId: action.targetId,
          targetTitle: action.targetTitle,
          reason,
          details: body,
        });
        notify('Report submitted to WORLDNEXA moderation.', 'success');
      }
      setBody('');
      onClose();
    } catch {
      notify('Could not submit request. Please check your details and try again.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0B1F3A]/60 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-lg p-6">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <p className="text-xs font-medium text-blue-700 mb-1">
              {action.mode === 'message' ? 'Direct Inquiry' : action.mode === 'review' ? 'Reviews & Ratings' : 'Moderation Report'}
            </p>
            <h2 className="text-lg font-semibold text-[#0B1F3A]">{action.targetTitle}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="text-slate-500 hover:text-slate-800 p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {action.mode === 'review' && (
            <div>
              <label htmlFor="rating-select" className="block text-sm font-medium text-slate-700 mb-1.5">
                Rating (1 to 5)
              </label>
              <select
                id="rating-select"
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
              >
                <option value={5}>5 — Excellent</option>
                <option value={4}>4 — Good</option>
                <option value={3}>3 — Satisfactory</option>
                <option value={2}>2 — Below Expectations</option>
                <option value={1}>1 — Poor</option>
              </select>
            </div>
          )}

          {action.mode === 'report' && (
            <div>
              <label htmlFor="reason-select" className="block text-sm font-medium text-slate-700 mb-1.5">
                Report Reason
              </label>
              <select
                id="reason-select"
                value={reason}
                onChange={(e) => setReason(e.target.value as ReportItem['reason'])}
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
              >
                <option value="spam">Spam or solicitation</option>
                <option value="fraud">Suspected fraud or misrepresentation</option>
                <option value="counterfeit">Counterfeit or unauthorized goods</option>
                <option value="harassment">Harassment or abuse</option>
                <option value="inappropriate">Inappropriate content</option>
                <option value="other">Other policy concern</option>
              </select>
            </div>
          )}

          <div>
            <label htmlFor="modal-body" className="block text-sm font-medium text-slate-700 mb-1.5">
              {action.mode === 'message' ? 'Message' : action.mode === 'review' ? 'Review Comment' : 'Details for Moderation'}
            </label>
            <textarea
              id="modal-body"
              required
              minLength={action.mode === 'message' ? 2 : 5}
              maxLength={1200}
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={
                action.mode === 'message'
                  ? 'Ask about pricing, MOQ, timelines, or terms...'
                  : action.mode === 'review'
                  ? 'Share specific feedback from your experience...'
                  : 'Describe what violates marketplace guidelines...'
              }
              className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium bg-blue-700 text-white rounded-md hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Submitting...' : action.mode === 'message' ? 'Send Message' : action.mode === 'review' ? 'Post Review' : 'Submit Report'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
