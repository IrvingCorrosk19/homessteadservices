import "package:flutter/material.dart";
import "package:provider/provider.dart";

import "../config.dart";
import "../push/push_service.dart";
import "../state/session_controller.dart";
import "batches_screen.dart";
import "campaigns_screen.dart";
import "customers_screen.dart";
import "errors_screen.dart";

class MoreScreen extends StatefulWidget {
  const MoreScreen({super.key});

  @override
  State<MoreScreen> createState() => _MoreScreenState();
}

class _MoreScreenState extends State<MoreScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      context.read<PushService>().refreshServerStatus();
    });
  }

  @override
  Widget build(BuildContext context) {
    final session = context.watch<SessionController>();
    final push = context.watch<PushService>();
    final server = push.serverPush;
    final serverEnabled = server == null ? "—" : (server["enabled"] == true ? "sí" : "no");
    final serverEnv = server == null ? "—" : "${server["env"] ?? "—"}";
    final webhook = server == null ? "—" : (server["webhookConfigured"] == true ? "sí" : "no");

    return Scaffold(
      appBar: AppBar(title: const Text("Más")),
      body: ListView(
        children: [
          ListTile(
            leading: const Icon(Icons.people_outline),
            title: const Text("Clientes"),
            onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CustomersScreen())),
          ),
          ListTile(
            leading: const Icon(Icons.collections_outlined),
            title: const Text("Lotes"),
            onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const BatchesScreen())),
          ),
          ListTile(
            leading: const Icon(Icons.campaign_outlined),
            title: const Text("Campañas"),
            onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CampaignsScreen())),
          ),
          ListTile(
            leading: const Icon(Icons.error_outline),
            title: const Text("Centro de fallos"),
            onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const ErrorsScreen())),
          ),
          const Divider(),
          ListTile(
            leading: const Icon(Icons.notifications_outlined),
            title: const Text("Notificaciones"),
            subtitle: Text(
              "Permiso: ${push.permissionLabel}\n"
              "Cliente: ${push.enabled ? "activo" : "inactivo"} · ${push.status}\n"
              "Token: ${push.tokenFingerprint}\n"
              "Servidor: enabled=$serverEnabled · env=$serverEnv · webhook=$webhook",
            ),
            isThreeLine: true,
            onTap: () => push.refreshServerStatus(),
          ),
          const Divider(),
          ListTile(
            title: const Text("Servidor"),
            subtitle: Text(session.baseUrl),
          ),
          ListTile(
            title: const Text("Zona horaria"),
            subtitle: const Text(kTimeZoneLabel),
          ),
          const ListTile(
            title: Text("Versión app"),
            subtitle: Text(kAppVersion),
          ),
          const Divider(),
          ListTile(
            leading: const Icon(Icons.logout),
            title: const Text("Cerrar sesión"),
            onTap: () async {
              final navigator = Navigator.of(context, rootNavigator: true);
              final localizations = MaterialLocalizations.of(context);
              final dialogRoute = DialogRoute<bool>(
                context: context,
                builder: (ctx) => AlertDialog(
                  title: const Text("Cerrar sesión"),
                  content: const Text("Se invalidará la sesión en el servidor."),
                  actions: [
                    TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text("Cancelar")),
                    FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text("Salir")),
                  ],
                ),
                barrierColor: Theme.of(context).dialogTheme.barrierColor ?? Colors.black54,
                barrierLabel: localizations.modalBarrierDismissLabel,
                themes: InheritedTheme.capture(from: context, to: navigator.context),
                traversalEdgeBehavior: TraversalEdgeBehavior.closedLoop,
              );
              navigator.push(dialogRoute);
              // Wait for exit transition — showDialog's Future completes on pop too early.
              final ok = await dialogRoute.completed;
              if (ok != true || !mounted) return;

              final session = context.read<SessionController>();

              // Drop any detail routes pushed above the shell before session tear-down.
              navigator.popUntil((route) => route.isFirst);
              await WidgetsBinding.instance.endOfFrame;
              if (!mounted) return;

              await session.logout();
            },
          ),
        ],
      ),
    );
  }
}
