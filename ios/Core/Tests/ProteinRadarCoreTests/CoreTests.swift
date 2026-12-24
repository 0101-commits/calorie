import XCTest
@testable import ProteinRadarCore

final class CoreTests: XCTestCase {
    private let now = ISO8601DateFormatter().date(from: "2026-10-01T12:00:00+09:00")!

    private func product(_ id: String, channel: String = "cvs", extra: String = "") throws -> Product {
        let json = #"{"menu_id":"\#(id)","channel":"\#(channel)","brand":"브랜드","name":"닭가슴살 \#(id)","category":"기타","verified_at":"2026-09-15"\#(extra)}"#
        return try HTTP.decode(Data(json.utf8))
    }

    func testFixturesDecode() async throws {
        let api = RadarAPI(demo: true)
        let index = try await api.index()
        let full = try await api.full()
        let meta = try await api.meta()
        XCTAssertGreaterThan(index.count, 30)
        XCTAssertEqual(Set(index.map(\.id)), Set(full.map(\.id)))
        XCTAssertNotNil(meta.rules_snapshot?.staleness)
        XCTAssertTrue(full.contains { $0.clean_report?.tokens?.isEmpty == false })
    }

    func testUnknownIsNotZero() throws {
        let p = try product("1", extra: #","sodium_mg":null,"sodium_mg_status":"unknown","fiber_g":0,"fiber_g_status":"unknown""#)
        XCTAssertEqual(Format.value(p.sodium_mg, p.sodium_mg_status, "mg"), "—")
        XCTAssertEqual(Format.value(p.fiber_g, p.fiber_g_status, "g"), "—")
        XCTAssertEqual(Format.price(p), "가격 미확인")
        XCTAssertNil(Ranking.pricePer100g(p))
    }

    func testHeldAndChannels() throws {
        let all = [
            try product("held", extra: #","grade_eligible":false,"ppr":99"#),
            try product("a", extra: #","grade_eligible":true,"grade":"A","ppr":5"#),
            try product("b", extra: #","grade_eligible":true,"grade":"C","ppr":9"#),
            try product("mart", channel: "mart", extra: #","grade_eligible":true,"ppr":20"#),
        ]
        func ids(_ f: RankingFilter) -> [String] {
            Ranking.list(all, mode: .store, sort: .ppr, filter: f, meta: nil, now: now).map(\.id)
        }
        XCTAssertEqual(ids(.all), ["b", "a"])
        XCTAssertEqual(ids(.top), ["a"])
        XCTAssertEqual(ids(.hold), ["held"])
    }

    func testStaleness() throws {
        let p = try product("1")
        XCTAssertEqual(Ranking.staleness(p, meta: nil, now: now), .fresh)
        XCTAssertEqual(Ranking.staleness(p, meta: nil, now: now.addingTimeInterval(100 * 86400)), .stale)
        XCTAssertEqual(Ranking.staleness(p, meta: nil, now: now.addingTimeInterval(200 * 86400)), .excluded)
    }

    func testHoldReason() {
        let r = HoldReason(missing_required: ["price_krw"], unknown_penalty_inputs: ["sodium_mg"])
        XCTAssertEqual(Format.holdReason(r), "가격 값이 실측이 아님, 나트륨 정보 없음")
    }

    func testSearch() throws {
        let index = Search.index([try product("초코"), try product("오리지널")])
        XCTAssertEqual(Search.products(index, "ㄷㄱㅅㅅ").count, 2)
        XCTAssertEqual(Search.products(index, "오리지널").first?.id, "오리지널")
        XCTAssertEqual(Search.products(index, "닭가슴쌀 초코").first?.id, "초코")
        XCTAssertTrue(Search.products(index, "  ").isEmpty)
    }
}
