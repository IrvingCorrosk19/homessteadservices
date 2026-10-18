import "package:flutter_test/flutter_test.dart";
import "package:homestead_control_mobile/util/client_phone.dart";

void main() {
  group("ClientPhone.classify", () {
    test("Panamá national 8 digits → +507", () {
      final p = ClientPhone.classify("6123-4567");
      expect(p.isValid, isTrue);
      expect(p.digits, "50761234567");
      expect(p.e164, "+50761234567");
    });

    test("does not duplicate +507", () {
      final p = ClientPhone.classify("+507 6123 4567");
      expect(p.digits, "50761234567");
      expect(p.e164, "+50761234567");
    });

    test("507 prefix without plus", () {
      final p = ClientPhone.classify("50761234567");
      expect(p.digits, "50761234567");
    });

    test("keeps valid international non-PA", () {
      final p = ClientPhone.classify("+15551234567");
      expect(p.isValid, isTrue);
      expect(p.digits, "15551234567");
      expect(p.e164, "+15551234567");
    });

    test("empty / invalid", () {
      expect(ClientPhone.classify("").status, ClientPhoneStatus.unknown);
      expect(ClientPhone.classify("abc").status, ClientPhoneStatus.invalid);
      expect(ClientPhone.classify("00000000").status, ClientPhoneStatus.invalid);
      expect(ClientPhone.classify("6123").status, ClientPhoneStatus.incomplete);
    });

    test("whatsapp uri uses client digits only", () {
      final p = ClientPhone.classify("61234567");
      final uri = p.whatsAppUri(message: "Hola");
      expect(uri!.host, "wa.me");
      expect(uri.path, "/50761234567");
      expect(uri.queryParameters["text"], "Hola");
      // Must never target a hardcoded commercial number.
      expect(uri.path.contains("66616580"), isFalse);
    });

    test("dial uri", () {
      final p = ClientPhone.classify("61234567");
      expect(p.dialUri()!.scheme, "tel");
      expect(p.dialUri()!.path, "+50761234567");
    });
  });
}
