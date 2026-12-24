import CryptoKit
import ExpoModulesCore
import Foundation
import os

public class DeviceHealthModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DeviceHealth")

    AsyncFunction("getMemoryAsync") { () -> [String: Any] in
      // iOS'ta anlamlı sınır cihazın değil, sürecin kalan payıdır (jetsam sınırı).
      let available = os_proc_available_memory()
      return [
        "totalBytes": Double(ProcessInfo.processInfo.physicalMemory),
        "availableBytes": Double(available),
        "processBytes": Double(Self.footprint()),
        "low": available > 0 && available < 200 * 1024 * 1024
      ]
    }

    AsyncFunction("getThermalStateAsync") { () -> String in
      switch ProcessInfo.processInfo.thermalState {
      case .nominal: return "nominal"
      case .fair: return "fair"
      case .serious: return "serious"
      case .critical: return "critical"
      @unknown default: return "unknown"
      }
    }

    AsyncFunction("sha256Async") { (path: String) throws -> String in
      let handle = try FileHandle(forReadingFrom: URL(fileURLWithPath: path))
      defer { try? handle.close() }
      var hasher = SHA256()
      var finished = false
      while !finished {
        try autoreleasepool {
          if let chunk = try handle.read(upToCount: 1 << 20), !chunk.isEmpty {
            hasher.update(data: chunk)
          } else {
            finished = true
          }
        }
      }
      return hasher.finalize().map { String(format: "%02x", $0) }.joined()
    }

    AsyncFunction("excludeFromBackupAsync") { (path: String) throws in
      var url = URL(fileURLWithPath: path)
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try url.setResourceValues(values)
    }
  }

  private static func footprint() -> UInt64 {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
    let result = withUnsafeMutablePointer(to: &info) {
      $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
        task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
      }
    }
    return result == KERN_SUCCESS ? info.phys_footprint : 0
  }
}
