import "package:flutter/material.dart";
import "package:provider/provider.dart";
import "package:url_launcher/url_launcher.dart";
import "package:uuid/uuid.dart";

import "../api/models.dart";
import "../state/session_controller.dart";
import "../theme/homestead_theme.dart";
import "../util/client_phone.dart";
import "../util/panama_time.dart";
import "quote_editor_screen.dart";

class RequestDetailScreen extends StatefulWidget {
  const RequestDetailScreen({
    super.key,
    required this.publicId,
    this.highlightAppointmentId,
  });
  final String publicId;
  /// When opened from a citation reminder, highlight this HA id in related cita.
  final String? highlightAppointmentId;

  @override
  State<RequestDetailScreen> createState() => _RequestDetailScreenState();
}

class _RequestDetailScreenState extends State<RequestDetailScreen> {
  ServiceRequestItem? _item;
  bool _loading = true;
  bool _busy = false;
  String? _error;
  final _uuid = const Uuid();

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final id = widget.publicId.trim();
    if (id.isEmpty) {
      setState(() {
        _error = "Identificador de solicitud vacío.";
        _loading = false;
      });
      return;
    }
    final session = context.read<SessionController>();
    if (!session.isAuthenticated) {
      setState(() {
        _error = "Sesión requerida para ver esta solicitud.";
        _loading = false;
      });
      return;
    }
    try {
      final item = await session.api.serviceRequestDetail(id);
      if (!mounted) return;
      if (!context.read<SessionController>().isAuthenticated) {
        setState(() {
          _error = "Sesión requerida para ver esta solicitud.";
          _loading = false;
          _item = null;
        });
        return;
      }
      setState(() {
        _item = item;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = "No se pudo cargar el detalle. Reintenta.";
        _loading = false;
      });
    }
  }

  Future<void> _setStatus(String status) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await context.read<SessionController>().api.patchRequestStatus(widget.publicId, status);
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _recordContact({required String channel}) async {
    if (_busy) return;
    final result = await showModalBottomSheet<String>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const ListTile(title: Text("Resultado del contacto", style: TextStyle(fontWeight: FontWeight.w700))),
            ListTile(title: const Text("Logré hablar / respondió"), onTap: () => Navigator.pop(ctx, "REACHED")),
            ListTile(title: const Text("No contestó"), onTap: () => Navigator.pop(ctx, "NO_ANSWER")),
            ListTile(title: const Text("Dejé mensaje"), onTap: () => Navigator.pop(ctx, "LEFT_MESSAGE")),
            ListTile(title: const Text("Número incorrecto"), onTap: () => Navigator.pop(ctx, "WRONG_NUMBER")),
            ListTile(title: const Text("Pidió que lo llamemos después"), onTap: () => Navigator.pop(ctx, "CALLBACK_REQUESTED")),
          ],
        ),
      ),
    );
    if (result == null || !mounted) return;

    DateTime? followUp;
    if (result == "CALLBACK_REQUESTED" || result == "NO_ANSWER" || result == "LEFT_MESSAGE") {
      followUp = DateTime.now().add(const Duration(days: 1));
      final picked = await showDatePicker(
        context: context,
        initialDate: followUp,
        firstDate: DateTime.now(),
        lastDate: DateTime.now().add(const Duration(days: 90)),
      );
      if (picked != null) {
        followUp = DateTime(picked.year, picked.month, picked.day, 10);
      }
    }

    setState(() => _busy = true);
    try {
      final res = await context.read<SessionController>().api.postCommercial(
            publicId: widget.publicId,
            body: {
              "action": "record_contact",
              "channel": channel,
              "result": result,
              "idempotencyKey": _uuid.v4(),
              "nextAction": followUp != null ? "CALL_BACK" : "WAIT_CUSTOMER",
              if (followUp != null) "nextFollowUpAt": followUp.toUtc().toIso8601String(),
            },
          );
      if (!mounted) return;
      if (res["ok"] != true) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text("${res["error"] ?? "Error"}")));
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(res["already"] == true ? "Contacto ya registrado" : "Contacto registrado")),
        );
        await _load();
      }
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _markLost() async {
    final reason = await showModalBottomSheet<String>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const ListTile(title: Text("Motivo de pérdida", style: TextStyle(fontWeight: FontWeight.w700))),
            ListTile(title: const Text("Precio"), onTap: () => Navigator.pop(ctx, "PRICE")),
            ListTile(title: const Text("Sin respuesta"), onTap: () => Navigator.pop(ctx, "NO_RESPONSE")),
            ListTile(title: const Text("Fuera de cobertura"), onTap: () => Navigator.pop(ctx, "OUT_OF_COVERAGE")),
            ListTile(title: const Text("Cliente desistió"), onTap: () => Navigator.pop(ctx, "CUSTOMER_WITHDREW")),
            ListTile(title: const Text("Otro"), onTap: () => Navigator.pop(ctx, "OTHER")),
          ],
        ),
      ),
    );
    if (reason == null || !mounted) return;
    setState(() => _busy = true);
    try {
      await context.read<SessionController>().api.postCommercial(
            publicId: widget.publicId,
            body: {"action": "set_stage", "stage": "LOST", "lostReason": reason},
          );
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _openQuote(ServiceRequestItem item) {
    Navigator.of(context)
        .push(
          MaterialPageRoute(
            builder: (_) => QuoteEditorScreen(
              publicId: item.publicId,
              customerName: item.name,
              service: item.service,
            ),
          ),
        )
        .then((_) => _load());
  }

  ClientPhone _clientPhone(ServiceRequestItem item) => ClientPhone.classify(item.phone);

  void _showPhoneIssue(ClientPhone phone) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(phone.errorMessage ?? "Teléfono del cliente no disponible.")),
    );
  }

  Future<void> _openWhatsApp(ServiceRequestItem item) async {
    final phone = _clientPhone(item);
    if (!phone.isValid) {
      _showPhoneIssue(phone);
      return;
    }
    final message = ClientPhone.defaultContactMessage(
      customerName: item.name,
      folio: item.publicId,
      service: item.service,
    );
    final httpsUri = phone.whatsAppUri(message: message);
    final schemeUri = phone.whatsAppSchemeUri(message: message);
    try {
      if (httpsUri != null && await canLaunchUrl(httpsUri)) {
        final ok = await launchUrl(httpsUri, mode: LaunchMode.externalApplication);
        if (ok) return;
      }
      if (schemeUri != null && await canLaunchUrl(schemeUri)) {
        final ok = await launchUrl(schemeUri, mode: LaunchMode.externalApplication);
        if (ok) return;
      }
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text("WhatsApp no está disponible en este dispositivo."),
        ),
      );
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text("No se pudo abrir WhatsApp. Comprueba que esté instalado."),
        ),
      );
    }
  }

  Future<void> _openDialer(ServiceRequestItem item) async {
    final phone = _clientPhone(item);
    if (!phone.isValid) {
      _showPhoneIssue(phone);
      return;
    }
    final uri = phone.dialUri();
    if (uri == null) {
      _showPhoneIssue(phone);
      return;
    }
    try {
      final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
      if (!ok && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text("No se pudo abrir el marcador.")),
        );
      }
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text("No se pudo abrir el marcador.")),
      );
    }
  }

  Future<void> _runDisposition(String action) async {
    final item = _item;
    if (item == null || _busy) return;
    if (!context.read<SessionController>().online) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text("Sin conexión. Esta acción necesita internet.")),
      );
      return;
    }

    final title = switch (action) {
      "reject" => "Rechazar solicitud",
      "cancel" => "Cancelar solicitud",
      "request_info" => "Pedir información",
      "reopen" => "Reabrir solicitud",
      _ => "Disposición",
    };

    // Push the sheet route explicitly and await [TransitionRoute.completed]
    // (not just popped): showModalBottomSheet returns on pop while the exit
    // animation / overlay may still hold InheritedWidget dependents.
    final navigator = Navigator.of(context);
    final localizations = MaterialLocalizations.of(context);
    final sheetRoute = ModalBottomSheetRoute<_DispositionPayload>(
      builder: (ctx) => _DispositionSheet(
        title: title,
        publicId: item.publicId,
        customerMessageDraft: item.customerMessageDraft,
      ),
      isScrollControlled: true,
      showDragHandle: true,
      capturedThemes: InheritedTheme.capture(from: context, to: navigator.context),
      barrierLabel: localizations.scrimLabel,
      barrierOnTapHint: localizations.scrimOnTapHint(localizations.bottomSheetLabel),
    );
    navigator.push(sheetRoute);
    final payload = await sheetRoute.completed;
    if (payload == null || !mounted) return;

    setState(() => _busy = true);
    final api = context.read<SessionController>().api;
    try {
      final result = await api.disposeServiceRequest(
            publicId: item.publicId,
            action: action,
            reasonCategory: payload.category,
            reason: payload.reason.isEmpty ? null : payload.reason,
            internalNote: payload.internal.isEmpty ? null : payload.internal,
            customerMessage: payload.customer.isEmpty ? null : payload.customer,
            sendCustomerMessage: payload.send,
            idempotencyKey: _uuid.v4(),
          );
      if (!mounted) return;
      if (result["ok"] == false) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text("${result["error"] ?? "No se pudo completar"}")),
        );
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(payload.send ? "Disposición registrada. Mensaje al cliente solicitado." : "Disposición registrada.")),
        );
      }
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _securityReview(String action) async {
    final item = _item;
    if (item == null || _busy) return;
    // Await [TransitionRoute.completed] so overlay entries are removed and
    // InheritedElement dependents are cleared before this page rebuilds.
    // showDialog's Future completes on pop — before the exit transition ends.
    final navigator = Navigator.of(context, rootNavigator: true);
    final dialogRoute = DialogRoute<String>(
      context: context,
      builder: (ctx) => _SecurityReviewDialog(action: action),
      barrierColor: Theme.of(context).dialogTheme.barrierColor ?? Colors.black54,
      barrierLabel: MaterialLocalizations.of(context).modalBarrierDismissLabel,
      themes: InheritedTheme.capture(from: context, to: navigator.context),
      traversalEdgeBehavior: TraversalEdgeBehavior.closedLoop,
    );
    navigator.push(dialogRoute);
    final reason = await dialogRoute.completed;
    if (reason == null || !mounted) return;

    setState(() => _busy = true);
    final api = context.read<SessionController>().api;
    try {
      await api.securityReviewServiceRequest(
            publicId: item.publicId,
            action: action,
            reason: reason.isEmpty ? null : reason,
          );
      if (!mounted) return;
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final item = _item;
    final online = context.watch<SessionController>().online;
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.publicId),
        actions: [
          IconButton(onPressed: _loading || _busy ? null : _load, icon: const Icon(Icons.refresh)),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(_error!, style: const TextStyle(color: HomesteadColors.danger), textAlign: TextAlign.center),
                        const SizedBox(height: 12),
                        OutlinedButton(onPressed: _load, child: const Text("Reintentar")),
                      ],
                    ),
                  ),
                )
              : item == null
                  ? const Center(child: Text("No encontrada"))
                  : ListView(
                      padding: const EdgeInsets.all(16),
                      children: [
                        if (!online)
                          Container(
                            margin: const EdgeInsets.only(bottom: 12),
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: HomesteadColors.danger.withValues(alpha: 0.1),
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: const Text(
                              "Sin conexión. Las acciones necesitan internet.",
                              style: TextStyle(color: HomesteadColors.danger),
                            ),
                          ),
                        if (item.securityReviewRequired)
                          Container(
                            margin: const EdgeInsets.only(bottom: 12),
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: HomesteadColors.accent.withValues(alpha: 0.15),
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: HomesteadColors.accentDeep.withValues(alpha: 0.4)),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Text(
                                  "Revisión de seguridad requerida",
                                  style: TextStyle(fontWeight: FontWeight.w700, color: HomesteadColors.accentDeep),
                                ),
                                if (item.securityReviewReason.isNotEmpty)
                                  Text(item.securityReviewReason, style: const TextStyle(color: HomesteadColors.charcoal)),
                              ],
                            ),
                          ),
                        Text(item.publicId, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 18)),
                        const SizedBox(height: 4),
                        Text("${item.name} · ${item.phone}"),
                        Text("${item.service} · ${item.status}"),
                        if (item.dispositionKind.isNotEmpty)
                          Text("Disposición: ${item.dispositionKind}", style: const TextStyle(color: HomesteadColors.mist)),
                        Text(formatPanamaIso(item.createdAt), style: const TextStyle(color: HomesteadColors.mist)),
                        const SizedBox(height: 12),
                        const Text("Contactar cliente", style: TextStyle(fontWeight: FontWeight.w700)),
                        const SizedBox(height: 8),
                        Row(
                          children: [
                            Expanded(
                              child: FilledButton.icon(
                                onPressed: _busy ? null : () => _openWhatsApp(item),
                                icon: const Icon(Icons.chat),
                                label: const Text("WhatsApp"),
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: OutlinedButton.icon(
                                onPressed: _busy ? null : () => _openDialer(item),
                                icon: const Icon(Icons.call_outlined),
                                label: const Text("Llamar"),
                              ),
                            ),
                          ],
                        ),
                        if (!_clientPhone(item).isValid) ...[
                          const SizedBox(height: 6),
                          Text(
                            _clientPhone(item).errorMessage ?? "Teléfono no disponible",
                            style: const TextStyle(color: HomesteadColors.mist, fontSize: 13),
                          ),
                        ],
                        const SizedBox(height: 6),
                        const Text(
                          "Abrir WhatsApp o el marcador no registra el contacto. Usa los botones de abajo.",
                          style: TextStyle(color: HomesteadColors.mist, fontSize: 12),
                        ),
                        const SizedBox(height: 8),
                        Row(
                          children: [
                            Expanded(
                              child: OutlinedButton(
                                onPressed: _busy ? null : () => _recordContact(channel: "WHATSAPP"),
                                child: const Text("Registrar contacto WA"),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: OutlinedButton(
                                onPressed: _busy ? null : () => _recordContact(channel: "PHONE"),
                                child: const Text("Registrar llamada"),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 16),
                        const Text("Seguimiento comercial", style: TextStyle(fontWeight: FontWeight.w700)),
                        const SizedBox(height: 6),
                        Text("Etapa: ${item.commercialStageLabel}  ·  ops: ${item.status}"),
                        if ((item.commercial?.originLabel ?? item.originLabel).isNotEmpty)
                          Text("Origen: ${item.commercial?.originLabel ?? item.originLabel}"),
                        if (item.lastContactAt.isNotEmpty)
                          Text("Último contacto: ${formatPanamaIso(item.lastContactAt)}"),
                        if (item.nextFollowUpAt.isNotEmpty)
                          Text(
                            "Próximo seguimiento: ${formatPanamaIso(item.nextFollowUpAt)}",
                            style: const TextStyle(color: HomesteadColors.accentDeep),
                          ),
                        if (item.commercial?.quote != null) ...[
                          Text(
                            "Cotización: ${item.commercial!.quote!["quoteNumber"] ?? ""} · "
                            "${item.commercial!.quote!["status"]} · "
                            "${item.commercial!.quote!["total"] ?? "—"} "
                            "${item.commercial!.quote!["currency"] ?? "PAB"}",
                          ),
                          if ("${item.commercial!.quote!["acceptedBy"] ?? ""}".isNotEmpty)
                            Text(
                              "Aceptación registrada por: ${item.commercial!.quote!["acceptedBy"]}",
                              style: const TextStyle(fontSize: 13),
                            ),
                        ],
                        const SizedBox(height: 8),
                        FilledButton.tonal(
                          onPressed: _busy ? null : () => _openQuote(item),
                          child: const Text("Cotización"),
                        ),
                        const SizedBox(height: 8),
                        OutlinedButton(
                          onPressed: _busy ? null : _markLost,
                          child: const Text("Marcar oportunidad perdida"),
                        ),
                        if (item.message.isNotEmpty) ...[
                          const SizedBox(height: 12),
                          const Text("Mensaje del cliente", style: TextStyle(fontWeight: FontWeight.w700)),
                          const SizedBox(height: 4),
                          Text(item.message),
                        ],
                        if (item.customerMessageDraft.isNotEmpty) ...[
                          const SizedBox(height: 12),
                          const Text("Borrador de mensaje al cliente", style: TextStyle(fontWeight: FontWeight.w700)),
                          const SizedBox(height: 4),
                          Text(item.customerMessageDraft),
                        ],
                        if (item.internalNote.isNotEmpty) ...[
                          const SizedBox(height: 12),
                          Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: const Color(0x140B1F33),
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Text(
                                  "Nota interna (solo equipo — no enviada al cliente)",
                                  style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                                ),
                                const SizedBox(height: 4),
                                Text(item.internalNote),
                              ],
                            ),
                          ),
                        ],
                        if (item.relatedAppointment != null) ...[
                          const SizedBox(height: 16),
                          Builder(
                            builder: (context) {
                              final appt = item.relatedAppointment!;
                              final highlight = (widget.highlightAppointmentId ?? "").trim();
                              final isFocus = highlight.isNotEmpty &&
                                  appt.appointmentId == highlight;
                              return Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    isFocus ? "Cita del aviso" : "Cita relacionada",
                                    style: const TextStyle(fontWeight: FontWeight.w700),
                                  ),
                                  const SizedBox(height: 8),
                                  Card(
                                    color: isFocus
                                        ? HomesteadColors.accent.withValues(alpha: 0.12)
                                        : null,
                                    shape: isFocus
                                        ? RoundedRectangleBorder(
                                            borderRadius: BorderRadius.circular(12),
                                            side: BorderSide(
                                              color: HomesteadColors.accentDeep.withValues(alpha: 0.5),
                                            ),
                                          )
                                        : null,
                                    child: ListTile(
                                      title: Text(
                                        appt.appointmentId.isEmpty ? "Cita" : appt.appointmentId,
                                        style: const TextStyle(fontWeight: FontWeight.w700),
                                      ),
                                      subtitle: Text(
                                        [
                                          if (appt.date.isNotEmpty) appt.date,
                                          if (appt.startTime.isNotEmpty) appt.startTime,
                                          if (appt.status.isNotEmpty) appt.status,
                                          if (appt.serviceLabel.isNotEmpty) appt.serviceLabel,
                                          if (appt.zone.isNotEmpty) appt.zone,
                                        ].join(" · "),
                                      ),
                                    ),
                                  ),
                                ],
                              );
                            },
                          ),
                        ],
                        const SizedBox(height: 16),
                        const Text("Historial", style: TextStyle(fontWeight: FontWeight.w700)),
                        const SizedBox(height: 8),
                        if (item.history.isEmpty)
                          const Text("Sin eventos en el historial.", style: TextStyle(color: HomesteadColors.mist))
                        else
                          ...item.history.map((h) {
                            return Card(
                              margin: const EdgeInsets.only(bottom: 8),
                              child: ListTile(
                                title: Text(h.action.isEmpty ? "Evento" : h.action),
                                subtitle: Text(
                                  [
                                    formatPanamaIso(h.at),
                                    if (h.actor.isNotEmpty) h.actor,
                                    if (h.note.isNotEmpty) h.note,
                                    if (h.isInternal) "(interno)",
                                  ].join(" · "),
                                ),
                              ),
                            );
                          }),
                        const SizedBox(height: 16),
                        const Text("Estado rápido", style: TextStyle(fontWeight: FontWeight.w700)),
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            OutlinedButton(
                              onPressed: _busy || !online ? null : () => _setStatus("CONTACTED"),
                              child: const Text("Contactada"),
                            ),
                            OutlinedButton(
                              onPressed: _busy || !online ? null : () => _setStatus("IN_PROGRESS"),
                              child: const Text("En curso"),
                            ),
                            OutlinedButton(
                              onPressed: _busy || !online ? null : () => _setStatus("COMPLETED"),
                              child: const Text("Completada"),
                            ),
                          ],
                        ),
                        const SizedBox(height: 16),
                        const Text("Disposición", style: TextStyle(fontWeight: FontWeight.w700)),
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            if (item.canReject)
                              OutlinedButton(
                                onPressed: _busy || !online ? null : () => _runDisposition("reject"),
                                child: const Text("Rechazar"),
                              ),
                            if (item.canCancel)
                              OutlinedButton(
                                onPressed: _busy || !online ? null : () => _runDisposition("cancel"),
                                child: const Text("Cancelar"),
                              ),
                            if (item.canRequestInfo)
                              OutlinedButton(
                                onPressed: _busy || !online ? null : () => _runDisposition("request_info"),
                                child: const Text("Pedir info"),
                              ),
                            if (item.canReopen)
                              FilledButton(
                                onPressed: _busy || !online ? null : () => _runDisposition("reopen"),
                                child: const Text("Reabrir"),
                              ),
                          ],
                        ),
                        const SizedBox(height: 16),
                        const Text("Seguridad", style: TextStyle(fontWeight: FontWeight.w700)),
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            if (!item.securityReviewRequired)
                              OutlinedButton(
                                onPressed: _busy || !online ? null : () => _securityReview("set"),
                                child: const Text("Marcar revisión seguridad"),
                              ),
                            if (item.securityReviewRequired)
                              FilledButton(
                                onPressed: _busy || !online ? null : () => _securityReview("resolve"),
                                child: const Text("Resolver revisión seguridad"),
                              ),
                          ],
                        ),
                        if (_busy) const Padding(padding: EdgeInsets.only(top: 16), child: LinearProgressIndicator()),
                      ],
                    ),
    );
  }
}

class _DispositionPayload {
  const _DispositionPayload({
    required this.category,
    required this.reason,
    required this.internal,
    required this.customer,
    required this.send,
  });
  final String category;
  final String reason;
  final String internal;
  final String customer;
  final bool send;
}

/// Security dialog without TextEditingController — avoids dispose races with
/// InheritedElement (MediaQuery/keyboard) during route pop (_dependents.isEmpty).
class _SecurityReviewDialog extends StatefulWidget {
  const _SecurityReviewDialog({required this.action});
  final String action;

  @override
  State<_SecurityReviewDialog> createState() => _SecurityReviewDialogState();
}

class _SecurityReviewDialogState extends State<_SecurityReviewDialog> {
  String _reason = "";

  void _confirm() {
    FocusScope.of(context).unfocus();
    Navigator.pop(context, _reason.trim());
  }

  @override
  Widget build(BuildContext context) {
    final isSet = widget.action == "set";
    return AlertDialog(
      title: Text(isSet ? "Marcar revisión de seguridad" : "Resolver revisión de seguridad"),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            isSet
                ? "La solicitud quedará marcada para revisión de seguridad."
                : "Se quitará la marca de revisión de seguridad.",
          ),
          if (isSet) ...[
            const SizedBox(height: 12),
            TextField(
              decoration: const InputDecoration(labelText: "Motivo"),
              maxLines: 2,
              onChanged: (v) => _reason = v,
              textInputAction: TextInputAction.done,
              onSubmitted: (_) => _confirm(),
            ),
          ],
        ],
      ),
      actions: [
        TextButton(
          onPressed: () {
            FocusScope.of(context).unfocus();
            Navigator.pop(context);
          },
          child: const Text("Cancelar"),
        ),
        FilledButton(onPressed: _confirm, child: const Text("Confirmar")),
      ],
    );
  }
}

/// Disposition sheet without TextEditingControllers (same dependents teardown race).
class _DispositionSheet extends StatefulWidget {
  const _DispositionSheet({
    required this.title,
    required this.publicId,
    required this.customerMessageDraft,
  });
  final String title;
  final String publicId;
  final String customerMessageDraft;

  @override
  State<_DispositionSheet> createState() => _DispositionSheetState();
}

class _DispositionSheetState extends State<_DispositionSheet> {
  late String _reason;
  late String _internal;
  late String _customer;
  String _category = DispositionReasonCategory.other;
  var _sendCustomer = false; // never default-on: isolated/fisica must opt in explicitly
  var _confirmed = false;

  @override
  void initState() {
    super.initState();
    _reason = "";
    _internal = "";
    _customer = widget.customerMessageDraft;
  }

  void _submit() {
    FocusScope.of(context).unfocus();
    Navigator.pop(
      context,
      _DispositionPayload(
        category: _category,
        reason: _reason.trim(),
        internal: _internal.trim(),
        customer: _customer.trim(),
        send: _sendCustomer,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        top: 8,
        bottom: MediaQuery.of(context).viewInsets.bottom + 16,
      ),
      child: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(widget.title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            Text("Solicitud ${widget.publicId}", style: const TextStyle(color: HomesteadColors.mist)),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: _category,
              decoration: const InputDecoration(labelText: "Motivo (categoría)"),
              items: [
                for (final c in DispositionReasonCategory.rejectChoices)
                  DropdownMenuItem(value: c.value, child: Text(c.label)),
              ],
              onChanged: (v) {
                if (v == null) return;
                // Mutate without setState — rebuilding FormField with a new
                // initialValue while dependents remain triggers framework assert.
                _category = v;
              },
            ),
            const SizedBox(height: 12),
            TextField(
              decoration: const InputDecoration(
                labelText: "Detalle del motivo (opcional)",
                helperText: "Visible en el historial administrativo",
              ),
              maxLines: 2,
              onChanged: (v) => _reason = v,
            ),
            const SizedBox(height: 12),
            TextField(
              decoration: const InputDecoration(
                labelText: "Nota interna (solo equipo)",
                helperText: "No se envía al cliente. No confundir con el mensaje al cliente.",
              ),
              maxLines: 2,
              onChanged: (v) => _internal = v,
            ),
            const SizedBox(height: 12),
            TextField(
              decoration: const InputDecoration(
                labelText: "Mensaje al cliente (borrador)",
                helperText: "Esto sí puede enviarse al cliente si marcas la casilla.",
              ),
              maxLines: 3,
              onChanged: (v) {
                _customer = v;
                if (_sendCustomer) setState(() {});
              },
            ),
            const SizedBox(height: 8),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text("Enviar mensaje al cliente"),
              subtitle: const Text("Si está apagado, solo se registra la disposición."),
              value: _sendCustomer,
              onChanged: (v) => setState(() => _sendCustomer = v),
            ),
            if (_sendCustomer && _customer.trim().isNotEmpty) ...[
              const SizedBox(height: 4),
              const Text("Vista previa del mensaje al cliente", style: TextStyle(fontWeight: FontWeight.w600)),
              const SizedBox(height: 4),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: const Color(0x330B1F33)),
                ),
                child: Text(_customer.trim()),
              ),
            ],
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              value: _confirmed,
              onChanged: (v) => setState(() => _confirmed = v ?? false),
              title: const Text("Confirmo esta acción"),
              controlAffinity: ListTileControlAffinity.leading,
            ),
            const SizedBox(height: 8),
            FilledButton(
              onPressed: _confirmed ? _submit : null,
              child: Text(widget.title),
            ),
            TextButton(
              onPressed: () {
                FocusScope.of(context).unfocus();
                Navigator.pop(context);
              },
              child: const Text("Cancelar"),
            ),
          ],
        ),
      ),
    );
  }
}
