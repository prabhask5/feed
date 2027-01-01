import Foundation
import Observation

/// Small files beside the shelf.
enum Files {
  /// Nothing in it goes into a backup of iCloud's or a computer's: thoughts are on the owner's server and on his phone.
  static func makeFolder(_ folder: URL) throws {
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    #if canImport(Darwin)
      var here = folder
      var about = URLResourceValues()
      about.isExcludedFromBackup = true
      try here.setResourceValues(about)
    #endif
  }
  /// Whole or not at all, and on the disk when it comes back.
  static func keep(_ value: some Encodable, to file: URL) throws {
    try keep(JSONEncoder().encode(value), to: file)
  }
  static func keep(_ data: Data, to file: URL) throws {
    try makeFolder(file.deletingLastPathComponent())
    #if os(iOS)
      try data.write(
        to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    #else
      try data.write(to: file, options: .atomic)
    #endif
    let written = try FileHandle(forUpdating: file)
    try written.synchronize()
    try written.close()
  }
  /// What can be fetched or worked out again.
  static func write(_ value: some Encodable, to file: URL) { try? keep(value, to: file) }
  static func write(_ data: Data, to file: URL) { try? keep(data, to: file) }

  static func size(of folder: URL) -> Int {
    let all = FileManager.default.enumerator(at: folder, includingPropertiesForKeys: [.fileSizeKey])
    var sum = 0
    while let file = all?.nextObject() as? URL {
      sum += (try? file.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
    }
    return sum
  }
}

/// What is begun and not printed. In memory at each letter, on the disk 250 ms after the last one, and never sent.
@MainActor @Observable
final class Drafts {
  var page: Draft? { didSet { if page != oldValue { soon() } } }
  var corrections: [String: Draft] = [:] { didSet { if corrections != oldValue { soon() } } }

  private struct Written: Codable {
    var page: Draft?
    var corrections: [String: Draft] = [:]
  }
  @ObservationIgnored private let file: URL?
  @ObservationIgnored private var writing: Task<Void, Never>?
  @ObservationIgnored private var isWritten = true

  init(in folder: URL?) {
    file = folder?.appendingPathComponent("drafts.json")
    guard let file, let data = try? Data(contentsOf: file),
      let it = try? JSONDecoder().decode(Written.self, from: data)
    else { return }
    page = it.page
    corrections = it.corrections
    isWritten = true
  }

  private func soon() {
    guard file != nil else { return }
    isWritten = false
    writing?.cancel()
    writing = Task {
      try? await Task.sleep(for: .milliseconds(250))
      if !Task.isCancelled { write() }
    }
  }
  /// At once: the app leaves the screen.
  func write() {
    writing?.cancel()
    guard !isWritten, let file else { return }
    // (no room now: it stays in memory, and is tried again with the next letter)
    isWritten = (try? Files.keep(Written(page: page, corrections: corrections), to: file)) != nil
  }
  func forget() {
    page = nil
    corrections = [:]
    writing?.cancel()
    isWritten = true
    if let file { try? FileManager.default.removeItem(at: file) }
  }
}
