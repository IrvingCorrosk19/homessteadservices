import "package:flutter/material.dart";
import "package:provider/provider.dart";

import "../api/models.dart";
import "../state/session_controller.dart";
import "../theme/homestead_theme.dart";
import "../util/panama_time.dart";
import "request_detail_screen.dart";

class RequestsScreen extends StatefulWidget {
  const RequestsScreen({super.key});

  @override
  State<RequestsScreen> createState() => _RequestsScreenState();
}

class _RequestsScreenState extends State<RequestsScreen> {
  final _q = TextEditingController();
  List<ServiceRequestItem> _items = [];
  bool _loading = true;
  String? _error;
  String _queue = "";

  static const _queues = <(String, String)>[
    ("", "Todas"),
    ("new_uncontacted", "Nuevas sin contactar"),
    ("followups_today", "Seguimiento hoy"),
    ("followups_overdue", "Vencidos"),
    ("quotes_pending", "Cotiz. pendientes"),
  ];

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final items = await context.read<SessionController>().api.serviceRequests(
            q: _q.text,
            queue: _queue,
          );
      if (!mounted) return;
      setState(() {
        _items = items;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    }
  }

  void _openDetail(ServiceRequestItem item) {
    final id = item.publicId.trim();
    if (id.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text("Esta fila no tiene folio HS válido.")),
      );
      return;
    }
    Navigator.of(context)
        .push(
          MaterialPageRoute(builder: (_) => RequestDetailScreen(publicId: id)),
        )
        .then((_) => _load());
  }

  @override
  Widget build(BuildContext context) {
    final online = context.watch<SessionController>().online;
    return Scaffold(
      appBar: AppBar(title: const Text("Solicitudes")),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
            child: TextField(
              controller: _q,
              decoration: InputDecoration(
                hintText: "Buscar HS-…, nombre o teléfono",
                suffixIcon: IconButton(
                  onPressed: _load,
                  icon: const Icon(Icons.search),
                  constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
                ),
              ),
              onSubmitted: (_) => _load(),
            ),
          ),
          SizedBox(
            height: 44,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12),
              children: _queues.map((entry) {
                final selected = _queue == entry.$1;
                return Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 4),
                  child: FilterChip(
                    label: Text(entry.$2),
                    selected: selected,
                    onSelected: (_) {
                      setState(() => _queue = entry.$1);
                      _load();
                    },
                  ),
                );
              }).toList(),
            ),
          ),
          if (!online)
            const Padding(
              padding: EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  "Sin conexión. Mostrando último resultado si hay.",
                  style: TextStyle(color: HomesteadColors.danger),
                ),
              ),
            ),
          if (_loading) const LinearProgressIndicator(),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                children: [
                  Text(_error!, style: const TextStyle(color: HomesteadColors.danger)),
                  const SizedBox(height: 8),
                  OutlinedButton(onPressed: _load, child: const Text("Reintentar")),
                ],
              ),
            ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: _load,
              child: _items.isEmpty && !_loading
                  ? ListView(children: const [SizedBox(height: 80), Center(child: Text("Sin solicitudes."))])
                  : ListView.separated(
                      padding: const EdgeInsets.all(16),
                      itemCount: _items.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 8),
                      itemBuilder: (context, index) {
                        final item = _items[index];
                        return Card(
                          child: InkWell(
                            borderRadius: BorderRadius.circular(16),
                            onTap: () => _openDetail(item),
                            child: Padding(
                              padding: const EdgeInsets.all(12),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Expanded(
                                        child: Text(
                                          item.publicId,
                                          style: const TextStyle(fontWeight: FontWeight.w700),
                                        ),
                                      ),
                                      Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                        decoration: BoxDecoration(
                                          color: HomesteadColors.navy.withValues(alpha: 0.08),
                                          borderRadius: BorderRadius.circular(8),
                                        ),
                                        child: Text(
                                          item.commercialStageLabel,
                                          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                                        ),
                                      ),
                                    ],
                                  ),
                                  Text("${item.name} · ${item.phone}"),
                                  Text("${item.service} · ops: ${item.status}"),
                                  if (item.nextFollowUpAt.isNotEmpty)
                                    Text(
                                      "Seguimiento: ${formatPanamaIso(item.nextFollowUpAt)}",
                                      style: const TextStyle(color: HomesteadColors.accentDeep),
                                    ),
                                  if (item.lastContactAt.isNotEmpty)
                                    Text(
                                      "Último contacto: ${formatPanamaIso(item.lastContactAt)}",
                                      style: const TextStyle(color: HomesteadColors.mist, fontSize: 13),
                                    ),
                                  if (item.quoteTotal != null)
                                    Text(
                                      "Cotiz. ${item.quoteStatus}: ${item.quoteTotal} PAB",
                                      style: const TextStyle(fontWeight: FontWeight.w600),
                                    ),
                                  Text(
                                    formatPanamaIso(item.createdAt),
                                    style: const TextStyle(color: HomesteadColors.mist),
                                  ),
                                  const SizedBox(height: 4),
                                  Align(
                                    alignment: Alignment.centerRight,
                                    child: TextButton(
                                      onPressed: () => _openDetail(item),
                                      child: const Text("Abrir detalle"),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        );
                      },
                    ),
            ),
          ),
        ],
      ),
    );
  }
}
