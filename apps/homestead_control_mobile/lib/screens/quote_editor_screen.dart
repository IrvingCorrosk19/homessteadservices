import "dart:convert";

import "package:flutter/material.dart";
import "package:flutter/services.dart";
import "package:provider/provider.dart";

import "../api/models.dart";
import "../state/session_controller.dart";
import "../theme/homestead_theme.dart";

class QuoteEditorScreen extends StatefulWidget {
  const QuoteEditorScreen({super.key, required this.publicId, required this.customerName, required this.service});
  final String publicId;
  final String customerName;
  final String service;

  @override
  State<QuoteEditorScreen> createState() => _QuoteEditorScreenState();
}

class _Line {
  _Line() {
    qtyCtrl.text = "1";
  }
  final descCtrl = TextEditingController();
  final qtyCtrl = TextEditingController();
  final priceCtrl = TextEditingController();

  void dispose() {
    descCtrl.dispose();
    qtyCtrl.dispose();
    priceCtrl.dispose();
  }
}

class _QuoteEditorScreenState extends State<QuoteEditorScreen> {
  final _lines = <_Line>[_Line()];
  final _discount = TextEditingController(text: "0");
  final _scope = TextEditingController();
  final _exclusions = TextEditingController();
  final _terms = TextEditingController();
  bool _loading = true;
  bool _busy = false;
  String? _error;
  String? _status;
  String? _quoteId;
  int _version = 1;
  double? _total;
  String _currency = "PAB";
  /// Local draft JSON when offline save fails.
  String? _localDraft;
  bool _applyTax = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final l in _lines) {
      l.dispose();
    }
    _discount.dispose();
    _scope.dispose();
    _exclusions.dispose();
    _terms.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final body = await context.read<SessionController>().api.getQuote(widget.publicId);
      final quote = body["quote"];
      if (quote is Map) {
        _applyQuote(Map<String, dynamic>.from(quote));
      }
      setState(() => _loading = false);
    } on ApiException catch (e) {
      setState(() {
        _error = e.message;
        _loading = false;
      });
    }
  }

  void _applyQuote(Map<String, dynamic> quote) {
    _quoteId = "${quote["quoteId"] ?? ""}";
    _version = int.tryParse("${quote["version"] ?? 1}") ?? 1;
    _status = "${quote["status"] ?? ""}";
    _currency = "${quote["currency"] ?? "PAB"}";
    _total = double.tryParse("${quote["total"] ?? ""}");
    _scope.text = "${quote["scopeText"] ?? ""}";
    _exclusions.text = "${quote["exclusionsText"] ?? ""}";
    _terms.text = "${quote["terms"] ?? ""}";
    _discount.text = "${quote["discount"] ?? 0}";
    final taxRate = quote["taxRate"];
    _applyTax = taxRate != null && double.tryParse("$taxRate") != null && double.parse("$taxRate") > 0;
    final items = quote["items"];
    if (items is List && items.isNotEmpty) {
      for (final l in _lines) {
        l.dispose();
      }
      _lines
        ..clear()
        ..addAll(
          items.whereType<Map>().map((raw) {
            final m = Map<String, dynamic>.from(raw);
            final line = _Line();
            line.descCtrl.text = "${m["description"] ?? ""}";
            line.qtyCtrl.text = "${m["quantity"] ?? 1}";
            line.priceCtrl.text = "${m["unitPrice"] ?? ""}";
            return line;
          }),
        );
    }
  }

  Map<String, dynamic> _payload() {
    return {
      "action": "save_draft",
      "items": _lines
          .map(
            (l) => {
              "description": l.descCtrl.text.trim(),
              "quantity": double.tryParse(l.qtyCtrl.text.replaceAll(",", ".")) ?? 0,
              "unitPrice": double.tryParse(l.priceCtrl.text.replaceAll(",", ".")) ?? 0,
            },
          )
          .toList(),
      "discount": double.tryParse(_discount.text.replaceAll(",", ".")) ?? 0,
      "taxRate": _applyTax ? 0.07 : null,
      "taxLabel": _applyTax ? "ITBMS (configurado)" : "",
      "scopeText": _scope.text.trim(),
      "exclusionsText": _exclusions.text.trim(),
      "terms": _terms.text.trim(),
      "currency": _currency,
    };
  }

  Future<void> _save() async {
    if (_busy) return;
    setState(() => _busy = true);
    final payload = _payload();
    _localDraft = jsonEncode(payload);
    try {
      final res = await context.read<SessionController>().api.postQuote(
            publicId: widget.publicId,
            body: payload,
          );
      if (!mounted) return;
      if (res["ok"] != true) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text("${res["error"] ?? "No se guardó"}")),
        );
        return;
      }
      _localDraft = null;
      final quote = res["quote"];
      if (quote is Map) _applyQuote(Map<String, dynamic>.from(quote));
      setState(() {});
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text("Borrador guardado")));
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            e.isOffline
                ? "Sin red. Borrador conservado en el dispositivo hasta reintentar."
                : e.message,
          ),
        ),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _markSent() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text("¿Marcar cotización enviada?"),
        content: const Text(
          "Solo confírmalo si ya compartiste la cotización con el cliente. "
          "Abrir el selector de compartir no marca enviada automáticamente.",
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text("Cancelar")),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text("Marcar enviada")),
        ],
      ),
    );
    if (ok != true || _quoteId == null) return;
    setState(() => _busy = true);
    try {
      final res = await context.read<SessionController>().api.postQuote(
            publicId: widget.publicId,
            body: {"action": "mark_sent", "quoteId": _quoteId},
          );
      if (!mounted) return;
      if (res["ok"] == true && res["quote"] is Map) {
        _applyQuote(Map<String, dynamic>.from(res["quote"] as Map));
        setState(() {});
      }
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(res["ok"] == true ? "Marcada como enviada" : "${res["error"]}")),
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _accept() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text("Registrar aceptación"),
        content: const Text(
          "Se registrará como aceptación anotada por el administrador. "
          "No simula firma digital del cliente ni implica cobro.",
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text("Cancelar")),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text("Registrar")),
        ],
      ),
    );
    if (ok != true || _quoteId == null) return;
    setState(() => _busy = true);
    try {
      final res = await context.read<SessionController>().api.postQuote(
            publicId: widget.publicId,
            body: {"action": "accept", "quoteId": _quoteId},
          );
      if (!mounted) return;
      if (res["ok"] == true && res["quote"] is Map) {
        _applyQuote(Map<String, dynamic>.from(res["quote"] as Map));
        setState(() {});
      }
    } on ApiException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _previewText() {
    final buf = StringBuffer()
      ..writeln("Homestead Services — Cotización")
      ..writeln("Folio solicitud: ${widget.publicId}")
      ..writeln("Cliente: ${widget.customerName}")
      ..writeln("Servicio: ${widget.service}")
      ..writeln("Cotización: ${_quoteId ?? "(borrador)"} v$_version")
      ..writeln("");
    for (final l in _lines) {
      buf.writeln("- ${l.descCtrl.text}: ${l.qtyCtrl.text} × ${l.priceCtrl.text} $_currency");
    }
    if (_scope.text.trim().isNotEmpty) {
      buf.writeln("\nAlcance:\n${_scope.text.trim()}");
    }
    if (_exclusions.text.trim().isNotEmpty) {
      buf.writeln("\nExclusiones:\n${_exclusions.text.trim()}");
    }
    if (_total != null) buf.writeln("\nTotal: $_total $_currency");
    buf.writeln("\nDocumento comercial. No es factura fiscal.");
    return buf.toString();
  }

  Future<void> _sharePreview() async {
    final text = _previewText();
    await Clipboard.setData(ClipboardData(text: text));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text(
          "Vista previa copiada al portapapeles. Pégala en WhatsApp si quieres. "
          "NO se marcó como enviada.",
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text("Cotización ${_quoteId ?? ""}".trim()),
        actions: [
          IconButton(
            onPressed: _busy ? null : _sharePreview,
            icon: const Icon(Icons.share_outlined),
            tooltip: "Vista previa / compartir",
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                if (_error != null)
                  Text(_error!, style: const TextStyle(color: HomesteadColors.danger)),
                Text(
                  "Estado: ${_status ?? "borrador"} · v$_version"
                  "${_total != null ? " · Total $_total $_currency" : ""}",
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 4),
                const Text(
                  "No es factura fiscal. La IA no define precios.",
                  style: TextStyle(color: HomesteadColors.mist, fontSize: 13),
                ),
                if (_localDraft != null) ...[
                  const SizedBox(height: 8),
                  const Text(
                    "Hay un borrador local pendiente de sincronizar.",
                    style: TextStyle(color: HomesteadColors.accentDeep),
                  ),
                ],
                const SizedBox(height: 12),
                const Text("Conceptos", style: TextStyle(fontWeight: FontWeight.w700)),
                ..._lines.asMap().entries.map((e) {
                  final i = e.key;
                  final l = e.value;
                  return Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Column(
                      children: [
                        TextField(
                          controller: l.descCtrl,
                          decoration: InputDecoration(labelText: "Concepto ${i + 1}"),
                        ),
                        Row(
                          children: [
                            Expanded(
                              child: TextField(
                                controller: l.qtyCtrl,
                                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r"[0-9.,]"))],
                                decoration: const InputDecoration(labelText: "Cant."),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: TextField(
                                controller: l.priceCtrl,
                                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r"[0-9.,]"))],
                                decoration: const InputDecoration(labelText: "Precio unit."),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  );
                }),
                TextButton.icon(
                  onPressed: () => setState(() => _lines.add(_Line())),
                  icon: const Icon(Icons.add),
                  label: const Text("Añadir concepto"),
                ),
                TextField(
                  controller: _discount,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(labelText: "Descuento (opcional)"),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text("Aplicar ITBMS 7%"),
                  subtitle: const Text("Solo si corresponde a tu configuración. Por defecto sin impuesto."),
                  value: _applyTax,
                  onChanged: (v) => setState(() => _applyTax = v),
                ),
                TextField(
                  controller: _scope,
                  maxLines: 3,
                  decoration: const InputDecoration(labelText: "Alcance"),
                ),
                TextField(
                  controller: _exclusions,
                  maxLines: 2,
                  decoration: const InputDecoration(labelText: "Exclusiones"),
                ),
                TextField(
                  controller: _terms,
                  maxLines: 2,
                  decoration: const InputDecoration(labelText: "Condiciones"),
                ),
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: _busy ? null : _save,
                  child: Text(_busy ? "Guardando…" : "Guardar borrador"),
                ),
                const SizedBox(height: 8),
                OutlinedButton(
                  onPressed: _busy ? null : _sharePreview,
                  child: const Text("Vista previa / compartir"),
                ),
                const SizedBox(height: 8),
                OutlinedButton(
                  onPressed: _busy || _quoteId == null ? null : _markSent,
                  child: const Text("Registrar envío al cliente"),
                ),
                const SizedBox(height: 8),
                OutlinedButton(
                  onPressed: _busy || _quoteId == null ? null : _accept,
                  child: const Text("Registrar aceptación (admin)"),
                ),
              ],
            ),
    );
  }
}
