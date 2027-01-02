-- Load test, 27 Dec 2026: the app's two lists look only at people and vacancies of the same work.
CREATE INDEX IF NOT EXISTS "JobSeekerTrade_trade_idx" ON "JobSeekerTrade"("trade");
CREATE INDEX IF NOT EXISTS "Vacancy_status_tradeSkill_idx" ON "Vacancy"("status", "tradeSkill");
