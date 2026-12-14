// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "SunbayCheckout",
    defaultLocalization: "en",
    platforms: [
        .iOS(.v15),
    ],
    products: [
        .library(
            name: "SunbayCheckout",
            targets: ["SunbayCheckout"]
        ),
        // Test scaffolding only: scriptable service doubles and demo fixtures for the SDK's own tests.
        // This is NOT a stable public API and MUST NOT be used in production integrations.
        .library(
            name: "SunbayCheckoutTestSupport",
            targets: ["SunbayCheckoutTestSupport"]
        ),
    ],
    targets: [
        .target(
            name: "SunbayCheckout",
            path: "Sources/SunbayCheckout",
            resources: [.process("Resources/Localizations"), .process("Resources/CardRules"), .process("Resources/Images"), .copy("Resources/PrivacyInfo.xcprivacy")]
        ),
        // Test scaffolding only: scriptable service doubles and demo fixtures. Depends only on
        // SunbayCheckout's public API.
        .target(
            name: "SunbayCheckoutTestSupport",
            dependencies: ["SunbayCheckout"],
            path: "Sources/SunbayCheckoutTestSupport"
        ),
    ]
)
