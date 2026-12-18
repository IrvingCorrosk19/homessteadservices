"use client";

import { useMemo, useState } from "react";
import { useToast } from "@/components/ui/Toast";

const REJECT_REASONS = [
  { id: "SECURITY_RISK", label: "Riesgo de seguridad" },
  { id: "OUT_OF_COVERAGE", label: "Fuera de cobertura" },
  { id: "SERVICE_NOT_OFFERED", label: "Servicio no ofrecido" },
  { id: "REQUIREMENTS_NOT_MET", label: "Condiciones o requisitos incumplidos" },
  { id: "NO_AVAILABILITY", label: "Falta de disponibilidad" },
  { id: "OTHER", label: "Otro" },
] as const;

export function RequestDispositionPanel({
  publicId,
  status,
  name,
}: {
  publicId: string;
  status: string;
  name: string;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<"reject" | "cancel" | "request_info" | "reopen">("reject");
  const [reasonCategory, setReasonCategory] = useState<string>("OUT_OF_COVERAGE");
  const [reason, setReason] = useState("");
  const [internalNote, setInternalNote] = useState("");
  const [customerMessage, setCustomerMessage] = useState("");
  const [sendCustomerMessage, setSendCustomerMessage] = useState(false);
  const [securityReason, setSecurityReason] = useState("");
  const [securityActive, setSecurityActive] = useState(false);

  const defaults = useMemo(() => {
    const first = name.trim().split(/\s+/)[0] || "cliente";
    if (action === "request_info") {
      return `Hola ${first},\n\nPara continuar con tu solicitud en Homestead Services necesitamos un poco más de información.\n\nPuedes responder a este mensaje. Gracias.`;
    }
    if (action === "cancel") {
      return `Hola ${first},\n\nConfirmamos la cancelación del servicio. Si necesitas reagendar más adelante, con gusto te atendemos.`;
    }
    return `Hola ${first},\n\nRevisamos tu solicitud y por ahora no podemos tomarla. Si quieres, podemos orientarte sobre alternativas. Gracias por escribirnos.`;
  }, [action, name]);

  async function runDisposition() {
    if (busy) return;
    if (!window.confirm("¿Confirmas esta acción? No se puede deshacer sin reapertura auditada.")) return;
    setBusy(true);
    const response = await fetch(`/api/admin/service-requests/${publicId}/disposition`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        reasonCategory,
        reason,
        internalNote,
        customerMessage: customerMessage.trim() || defaults,
        sendCustomerMessage,
        confirm: true,
        idempotencyKey: `${action}:${publicId}:${Date.now()}`,
      }),
    });
    const data = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok || !data.ok) {
      toast.push({
        kind: "error",
        title: "No se completó la acción",
        body: String(data.error || response.status),
      });
      return;
    }
    toast.push({
      kind: "success",
      title: "Acción registrada",
      body: sendCustomerMessage
        ? "La notificación al cliente quedó en cola (sin incluir la nota interna)."
        : "Sin envío al cliente. Quedó el historial interno.",
    });
    window.location.reload();
  }

  async function toggleSecurity(kind: "set" | "resolve") {
    if (busy) return;
    if (!window.confirm(kind === "set" ? "¿Marcar revisión de seguridad?" : "¿Resolver revisión de seguridad?")) return;
    setBusy(true);
    const response = await fetch(`/api/admin/service-requests/${publicId}/security-review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: kind,
        reason: securityReason,
        confirm: true,
      }),
    });
    const data = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok || !data.ok) {
      toast.push({ kind: "error", title: "No se actualizó la revisión", body: String(data.error || "") });
      return;
    }
    setSecurityActive(kind === "set");
    toast.push({
      kind: "success",
      title: kind === "set" ? "Revisión de seguridad activa" : "Revisión resuelta",
      body: kind === "set" ? "Bloquea confirmación automática de citas." : "Ya se puede retomar el flujo normal.",
    });
  }

  return (
    <section className="hs-admin-panel" style={{ marginTop: 24 }}>
      <h2 style={{ fontSize: "1.05rem", marginBottom: 8 }}>Disposición operativa</h2>
      <p style={{ color: "var(--hs-mist, #667)", fontSize: "0.9rem" }}>
        Estado actual: <strong>{status}</strong>. La nota interna nunca se envía al cliente.
      </p>
      <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
        <label>
          Acción
          <select value={action} onChange={(e) => setAction(e.target.value as typeof action)} disabled={busy}>
            <option value="reject">Rechazar solicitud (pendiente)</option>
            <option value="cancel">Cancelar servicio</option>
            <option value="request_info">Solicitar información</option>
            <option value="reopen">Reabrir (sin recuperar cita)</option>
          </select>
        </label>
        {(action === "reject" || action === "cancel") && (
          <label>
            Motivo
            <select value={reasonCategory} onChange={(e) => setReasonCategory(e.target.value)} disabled={busy}>
              {REJECT_REASONS.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Detalle público (opcional)
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} disabled={busy} />
        </label>
        <label>
          Nota interna (privada)
          <textarea value={internalNote} onChange={(e) => setInternalNote(e.target.value)} rows={2} disabled={busy} />
        </label>
        <label>
          Vista previa mensaje al cliente
          <textarea
            value={customerMessage || defaults}
            onChange={(e) => setCustomerMessage(e.target.value)}
            rows={5}
            disabled={busy}
          />
        </label>
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input
            type="checkbox"
            checked={sendCustomerMessage}
            onChange={(e) => setSendCustomerMessage(e.target.checked)}
            disabled={busy}
          />
          Enviar mensaje al cliente por canal disponible
        </label>
        <button type="button" onClick={runDisposition} disabled={busy}>
          Confirmar {action === "reject" ? "rechazo" : action === "cancel" ? "cancelación" : action}
        </button>
      </div>

      <hr style={{ margin: "20px 0" }} />
      <h3 style={{ fontSize: "1rem" }}>Revisión de seguridad</h3>
      <p style={{ fontSize: "0.9rem", color: "var(--hs-mist, #667)" }}>
        Visible solo para personal autorizado. Bloquea confirmación automática de citas mientras esté activa.
      </p>
      <textarea
        placeholder="Motivo de la marca"
        value={securityReason}
        onChange={(e) => setSecurityReason(e.target.value)}
        rows={2}
        disabled={busy}
      />
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <button type="button" onClick={() => toggleSecurity("set")} disabled={busy || securityActive}>
          Marcar revisión
        </button>
        <button type="button" onClick={() => toggleSecurity("resolve")} disabled={busy}>
          Resolver revisión
        </button>
      </div>
    </section>
  );
}
