import { PERMISSION_GUIDE_ITEMS } from '../data/policyMatrixData';
import type { PermissionKey, PermissionMap } from '../engine/types';

interface PermissionsGuideViewProps {
  permissions: PermissionMap;
  onTogglePermission: (key: PermissionKey) => void;
  onResetPermissions: () => void;
}

export function PermissionsGuideView({
  permissions,
  onTogglePermission,
  onResetPermissions,
}: PermissionsGuideViewProps) {
  return (
    <div className="space-y-8">
      {/* Interactive Permission Matrix Synced With Simulator */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Manual User Grants vs. System-Signature Permissions
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Toggle any user-grantable permission below to immediately test missing-permission fallbacks in the Live Simulator.
            </p>
          </div>
          <button
            type="button"
            onClick={onResetPermissions}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            Reset Defaults
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                <th className="px-5 py-3 font-medium">Permission / Role</th>
                <th className="px-4 py-3 font-medium">When to Request</th>
                <th className="px-4 py-3 font-medium">Fallback Behavior</th>
                <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Simulator State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {PERMISSION_GUIDE_ITEMS.map((item) => {
                const granted = item.key ? permissions[item.key] : false;
                return (
                  <tr key={item.id} className="align-top hover:bg-slate-50/60">
                    <td className="px-5 py-3.5">
                      <p className="font-mono text-xs font-semibold text-slate-900">{item.name}</p>
                      <p className="mt-1 text-slate-600">{item.purpose}</p>
                      <p className="mt-1 text-[11px] text-slate-400">{item.category}</p>
                    </td>
                    <td className="px-4 py-3.5 text-slate-700">{item.timing}</td>
                    <td className="px-4 py-3.5 text-slate-600">{item.fallback}</td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      {item.userGrantable && item.key ? (
                        <button
                          type="button"
                          onClick={() => onTogglePermission(item.key!)}
                          aria-pressed={granted}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                            granted
                              ? 'border-emerald-700 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                              : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {granted ? 'Granted' : 'Revoked'}
                        </button>
                      ) : (
                        <span className="font-medium text-red-700">Platform Signed Only</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* WhatsApp Integration Architectural Comparison */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-slate-900">
          WhatsApp Messaging: Intent Deep-Link vs. AccessibilityService
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Recommended architecture: ship <span className="font-mono text-xs text-slate-900">api.whatsapp.com/send</span> Intent navigation as the default Play-compliant flow, and only expose the time-boxed <span className="font-mono text-xs text-slate-900">WhatsAppAccessibilityService</span> as an explicit opt-in for accessibility or enterprise deployments.
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 pr-4 font-medium">Dimension</th>
                <th className="py-2.5 pr-4 font-medium">Intent Deep-Link (Recommended Default)</th>
                <th className="py-2.5 font-medium">AccessibilityService Auto-Click (Optional)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-900">User Flow</td>
                <td className="py-3 pr-4 text-slate-600">
                  Opens exact E.164 chat with draft pre-filled; user taps Send once.
                </td>
                <td className="py-3 text-slate-600">
                  Opens chat and clicks Send automatically via 8-second one-shot trigger.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-900">Google Play Compliance</td>
                <td className="py-3 pr-4 font-medium text-emerald-700">Fully compliant</td>
                <td className="py-3 font-medium text-amber-700">
                  Restricted — Play rejects automation-only Accessibility apps
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-900">Maintenance Stability</td>
                <td className="py-3 pr-4 text-slate-600">
                  High — uses official WhatsApp URL scheme independent of UI view IDs.
                </td>
                <td className="py-3 text-slate-600">
                  Fragile — depends on com.whatsapp:id/send &amp; entry node structure.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-900">Lock-Screen Execution</td>
                <td className="py-3 pr-4 text-slate-600">Blocked while securely locked</td>
                <td className="py-3 text-slate-600">Blocked while securely locked</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
