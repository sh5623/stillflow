import Foundation

// Used only on the user's Open action, after verifying the Orca process tree.
// No terminal listing, transcript, command line or environment is needed.
struct OrcaTerminal: Sendable {
  let tool: URL
  let handle: String

  private struct Refusal: Decodable {
    let ok: Bool
    let error: Reason
    struct Reason: Decodable {
      let code: String
      let message: String
    }
  }
  private struct Show: Decodable {
    let ok: Bool
    let result: Location
    struct Location: Decodable {
      let orcaSessionId: String
      let kind: String
      let places: [Place]
    }
    struct Place: Decodable {
      let orcaSessionId: String
      let hostId: String
      let kind: String
      let agent: String
      let terminalHandle: String
    }
  }
  private struct Switch: Decodable {
    let ok: Bool
    let result: Result
    struct Result: Decodable { let focus: Focus }
    struct Focus: Decodable {
      let handle: String
      let navigated: Bool
    }
  }

  // Orca gives provider IDs their own diagnostic with the address to use.
  // Refuse multiple suggested addresses, unexpected formats and foreign IDs.
  static func address(_ data: Data, session: String) -> String? {
    guard let result = try? JSONDecoder().decode(Refusal.self, from: data),
      !result.ok, result.error.code == "agent_provider_id",
      result.error.message.hasPrefix(session + " ")
    else { return nil }
    let parts = result.error.message.components(separatedBy: "orca_session_id:")
    guard parts.count == 2 else { return nil }
    let address = parts[1].hasSuffix(".") ? String(parts[1].dropLast()) : parts[1]
    guard address.range(of: #"\A[A-Za-z0-9_-]{8,128}\z"#, options: .regularExpression) != nil else {
      return nil
    }
    return address
  }
  static func terminal(_ data: Data, address: String, provider: String) -> String? {
    guard let response = try? JSONDecoder().decode(Show.self, from: data), response.ok,
      response.result.orcaSessionId == address, response.result.kind == "terminal",
      response.result.places.count == 1, let place = response.result.places.first,
      place.agent == provider, place.orcaSessionId == address, place.kind == "terminal",
      place.hostId == "local",
      place.terminalHandle.range(of: #"\Aterm_[a-zA-Z0-9_-]{1,128}\z"#, options: .regularExpression)
        != nil
    else { return nil }
    return place.terminalHandle
  }
  static func resolve(tool: URL, id: String) async throws -> Self? {
    let components = id.split(separator: ":", omittingEmptySubsequences: false)
    guard components.count == 2, ["claude", "codex"].contains(components[0]),
      components[1].range(of: #"\A[A-Za-z0-9][A-Za-z0-9_-]{0,127}\z"#, options: .regularExpression)
        != nil
    else { return nil }
    let session = String(components[1])
    let addressData = try await Local.run(
      tool, ["agent", "show", session, "--json"], input: Data(), timeout: 2,
      acceptedExitCodes: [0, 1])
    guard let address = address(addressData, session: session) else { return nil }
    let details = try await Local.run(
      tool, ["agent", "show", "orca_session_id:" + address, "--json"], input: Data(), timeout: 2)
    guard let handle = terminal(details, address: address, provider: String(components[0])) else {
      return nil
    }
    return Self(tool: tool, handle: handle)
  }
  func confirmed(_ data: Data) -> Bool {
    guard let reply = try? JSONDecoder().decode(Switch.self, from: data) else { return false }
    return reply.ok && reply.result.focus.handle == handle && reply.result.focus.navigated
  }
  func focus() async throws -> Bool {
    let data = try await Local.run(
      tool, ["terminal", "switch", "--terminal", handle, "--json"], input: Data(), timeout: 4)
    return confirmed(data)
  }
}
