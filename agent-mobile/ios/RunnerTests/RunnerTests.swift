import Foundation
import Testing

struct RunnerTests {

  @Test func appBundleIdentifier() {
    #expect(Bundle.main.bundleIdentifier == "com.nukhba.npay")
  }

}
