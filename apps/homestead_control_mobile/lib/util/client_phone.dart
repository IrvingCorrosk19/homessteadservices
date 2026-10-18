/// Client phone normalization for Homestead Control (Panamá default).
/// Never uses Homestead commercial WhatsApp as a fallback destination.
library;

enum ClientPhoneStatus { valid, invalid, incomplete, unknown }

class ClientPhone {
  const ClientPhone({
    required this.status,
    required this.digits,
    required this.e164,
    required this.national,
    required this.display,
    this.errorMessage,
  });

  final ClientPhoneStatus status;
  /// Digits without + (e.g. 50761234567) for wa.me.
  final String digits;
  final String e164;
  final String national;
  final String display;
  final String? errorMessage;

  bool get isValid => status == ClientPhoneStatus.valid && digits.isNotEmpty;

  static const _countryCode = "507";
  static const _nationalLength = 8;
  static final _allSame = RegExp(r"^(\d)\1+$");

  static ClientPhone classify(String? raw) {
    final trimmed = (raw ?? "").trim();
    if (trimmed.isEmpty) {
      return const ClientPhone(
        status: ClientPhoneStatus.unknown,
        digits: "",
        e164: "",
        national: "",
        display: "",
        errorMessage: "Esta solicitud no tiene teléfono del cliente.",
      );
    }
    if (RegExp(r"[A-Za-z]").hasMatch(trimmed)) {
      return const ClientPhone(
        status: ClientPhoneStatus.invalid,
        digits: "",
        e164: "",
        national: "",
        display: "",
        errorMessage: "El teléfono del cliente no es válido.",
      );
    }
    final digits = trimmed.replaceAll(RegExp(r"\D"), "");
    if (digits.isEmpty) {
      return const ClientPhone(
        status: ClientPhoneStatus.unknown,
        digits: "",
        e164: "",
        national: "",
        display: "",
        errorMessage: "Esta solicitud no tiene teléfono del cliente.",
      );
    }
    if (_allSame.hasMatch(digits) || digits == "123" || digits == "000") {
      return ClientPhone(
        status: ClientPhoneStatus.invalid,
        digits: digits,
        e164: "",
        national: "",
        display: "",
        errorMessage: "El teléfono del cliente no es válido.",
      );
    }

    final national = _panamaNational(digits);
    if (national != null) {
      return ClientPhone(
        status: ClientPhoneStatus.valid,
        digits: "$_countryCode$national",
        e164: "+$_countryCode$national",
        national: national,
        display: "+$_countryCode$national",
      );
    }

    if (digits.length < _nationalLength) {
      return ClientPhone(
        status: ClientPhoneStatus.incomplete,
        digits: digits,
        e164: "",
        national: "",
        display: "",
        errorMessage: "El teléfono del cliente está incompleto.",
      );
    }

    // Preserve valid international numbers that are not Panamá local.
    if (digits.length >= 10 &&
        digits.length <= 15 &&
        !digits.startsWith(_countryCode)) {
      return ClientPhone(
        status: ClientPhoneStatus.valid,
        digits: digits,
        e164: "+$digits",
        national: "",
        display: "+$digits",
      );
    }

    if (digits.length > _nationalLength && digits.length < _countryCode.length + _nationalLength) {
      return ClientPhone(
        status: ClientPhoneStatus.incomplete,
        digits: digits,
        e164: "",
        national: "",
        display: "",
        errorMessage: "El teléfono del cliente está incompleto.",
      );
    }

    return ClientPhone(
      status: ClientPhoneStatus.invalid,
      digits: digits,
      e164: "",
      national: "",
      display: "",
      errorMessage: "El teléfono del cliente no es válido.",
    );
  }

  static String? _panamaNational(String digits) {
    if (digits.length == _nationalLength) return digits;
    if (digits.length == _countryCode.length + _nationalLength && digits.startsWith(_countryCode)) {
      return digits.substring(_countryCode.length);
    }
    return null;
  }

  /// WhatsApp https link (editable compose). Null if invalid.
  Uri? whatsAppUri({String? message}) {
    if (!isValid) return null;
    final params = <String, String>{};
    if (message != null && message.trim().isNotEmpty) {
      params["text"] = message.trim();
    }
    return Uri.https("wa.me", "/$digits", params.isEmpty ? null : params);
  }

  /// Native WhatsApp scheme fallback.
  Uri? whatsAppSchemeUri({String? message}) {
    if (!isValid) return null;
    return Uri(
      scheme: "whatsapp",
      host: "send",
      queryParameters: {
        "phone": digits,
        if (message != null && message.trim().isNotEmpty) "text": message.trim(),
      },
    );
  }

  /// Dialer URI (user confirms the call).
  Uri? dialUri() {
    if (!isValid || e164.isEmpty) return null;
    return Uri(scheme: "tel", path: e164);
  }

  static String defaultContactMessage({
    required String customerName,
    required String folio,
    required String service,
  }) {
    final name = customerName.trim().isEmpty ? "cliente" : customerName.trim();
    final svc = service.trim().isEmpty ? "servicio" : service.trim();
    final id = folio.trim().isEmpty ? "su solicitud" : folio.trim();
    return "Hola, $name. Te contactamos de Homestead Services por tu solicitud $id de $svc.";
  }
}
