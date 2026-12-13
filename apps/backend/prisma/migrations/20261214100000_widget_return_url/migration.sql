-- Web widget: page the phone returns to after a verified call (optional, same origin as the widget page).
ALTER TABLE "ArsSession" ADD COLUMN "widgetReturnUrl" TEXT;
