import Foundation

// 자료의 원본은 data.json, data_index.json, data_meta.json (scripts/build.js 가 만든다).
// 규칙: 모르는 값은 0 이 아니다. 판정은 빌드가 계산한 값을 읽기만 한다.

/// 목록용(data_index.json)과 전체(data.json)를 한 모양으로 읽는다. 목록에 없는 칸은 nil 이다.
public struct Product: Decodable, Identifiable, Sendable {
    public let menu_id: String
    public let channel: String
    public let brand: String
    public let name: String
    public let category: String
    public let price_krw: Double?
    public let price_krw_status: String?
    public let serving_g: Double?
    public let serving_g_status: String?
    public let kcal: Double?
    public let kcal_status: String?
    public let protein_g: Double?
    public let protein_g_status: String?
    public let carb_g: Double?
    public let carb_g_status: String?
    public let sugar_g: Double?
    public let sugar_g_status: String?
    public let fat_g: Double?
    public let fat_g_status: String?
    public let sat_fat_g: Double?
    public let sat_fat_g_status: String?
    public let trans_fat_g: Double?
    public let trans_fat_g_status: String?
    public let sodium_mg: Double?
    public let sodium_mg_status: String?
    public let fiber_g: Double?
    public let fiber_g_status: String?
    public let ppr: Double?
    public let ppr_grade: String?
    public let cpd: Double?
    public let cpd_grade: String?
    public let npi: Double?
    public let npi_grade: String?
    public let grade: String?
    public let grade_avg: Double?
    public let grade_eligible: Bool?
    public let grade_hold_reason: HoldReason?
    public let pw: Double?
    public let pw_tier: String?
    public let pw_label: String?
    public let pw_breakdown: [Washing]?
    public let protein_source: String?
    public let penalties: [Penalty]?
    public let penalty_unresolved: [String]?
    public let clean_tier: String?
    public let clean_score: Double?
    public let clean_report: CleanReport?
    public let ingredients_raw: String?
    public let sweetener_group: String?
    public let absorption: String?
    public let absorption_basis: [String]?
    public let source_type: String?
    public let source_url: String?
    public let verified_at: String?
    public let rule_version: String?

    public var id: String { menu_id }
    /// 빌드가 보류한 것만 보류다.
    public var isHeld: Bool { grade_eligible == false }
}

public struct HoldReason: Decodable, Sendable {
    public let missing_required: [String]?
    public let unknown_penalty_inputs: [String]?
}

public struct Washing: Decodable, Sendable {
    public let code: String
    public let score: Double
    public let reason: String
}

public struct Penalty: Decodable, Sendable {
    public let label: String
    public let deduction: Double?
    public let estimated: Bool?
}

public struct CleanReport: Decodable, Sendable {
    public struct Stats: Decodable, Sendable {
        public let goodCount: Int
        public let neutralCount: Int
        public let cautionCount: Int
        public let badCount: Int
    }
    public struct Teardown: Decodable, Sendable {
        public let badge: String?
        public let title: String?
        public let desc: String?
    }
    public struct Token: Decodable, Sendable {
        public let name: String
        public let tier: Int
    }
    public let tierLabel: String?
    public let stats: Stats?
    public let teardowns: [String: Teardown]?
    public let tokens: [Token]?
}

public struct DataMeta: Decodable, Sendable {
    public struct Snapshot: Decodable, Sendable {
        public struct Staleness: Decodable, Sendable {
            public let stale_days: Int?
            public let rank_exclude_days: Int?
        }
        public let staleness: Staleness?
        public let daily_standards: [String: Double]?
    }
    public let total_count: Int?
    public let hold_count: Int?
    public let latest_verified_at: String?
    public let rules_snapshot: Snapshot?
}
