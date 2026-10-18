import "package:flutter_test/flutter_test.dart";
import "package:homestead_control_mobile/push/push_service.dart";

void main() {
  group("PushDeepLink.resolve", () {
    test("service_request HS folio", () {
      final link = PushDeepLink.resolve(
        type: "service_request",
        id: "HS-2026-000149",
        route: "/solicitudes/HS-2026-000149",
      );
      expect(link, isNotNull);
      expect(link!.isServiceRequest, isTrue);
      expect(link.id, "HS-2026-000149");
    });

    test("appointment HA id", () {
      final link = PushDeepLink.resolve(
        type: "appointment",
        id: "HA-A06-E2E-abc",
        route: "/citas/HA-A06-E2E-abc",
      );
      expect(link, isNotNull);
      expect(link!.isAppointment, isTrue);
      expect(link.id, "HA-A06-E2E-abc");
    });

    test("rejects empty / unknown / arbitrary URL as id", () {
      expect(PushDeepLink.resolve(type: "service_request", id: ""), isNull);
      expect(PushDeepLink.resolve(type: "foo", id: "HS-2026-000001"), isNull);
      expect(
        PushDeepLink.resolve(type: "service_request", id: "https://evil.example/x"),
        isNull,
      );
      expect(
        PushDeepLink.resolve(type: "service_request", id: "../etc/passwd"),
        isNull,
      );
    });

    test("ignores untrusted route for destination (id wins)", () {
      final link = PushDeepLink.resolve(
        type: "service_request",
        id: "HS-2026-000010",
        route: "https://evil.example/phishing",
      );
      expect(link!.destinationPath, "/solicitudes/HS-2026-000010");
      expect(link.routeTrusted, isFalse);
    });
  });

  group("PushService pending navigation session gate", () {
    tearDown(() {
      PushService.instance.endLogout();
      PushService.instance.clearPendingNavigation();
    });

    test("endLogout / registerAfterAuth path keeps cold-start pending", () {
      final link = PushDeepLink.resolve(
        type: "service_request",
        id: "HS-2026-000154",
      )!;
      PushService.instance.endLogout();
      PushService.instance.setPendingNavigation(link);
      // Simulates registerAfterAuth → endLogout during bootstrap.
      PushService.instance.endLogout();
      expect(PushService.instance.pendingNavigation?.id, "HS-2026-000154");
    });

    test("beginLogout clears pending and blocks setPending", () {
      final link = PushDeepLink.resolve(
        type: "appointment",
        id: "HA-A06-E2E-test",
      )!;
      PushService.instance.endLogout();
      PushService.instance.setPendingNavigation(link);
      PushService.instance.beginLogout();
      expect(PushService.instance.pendingNavigation, isNull);
      PushService.instance.setPendingNavigation(link);
      expect(PushService.instance.pendingNavigation, isNull);
      PushService.instance.endLogout();
    });
  });
}
