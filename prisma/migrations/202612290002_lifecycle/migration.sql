-- Добавляем два демонстрационных состояния. Изначальная строка заказа остаётся в базе.
ALTER TABLE "Session" DROP CONSTRAINT "session_stage",
 ADD CONSTRAINT "session_stage" CHECK (stage IN ('received','matching','review','waiting','confirmed','shipping','shipped','completed'));
