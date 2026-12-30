package app.mmlo.tucano.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;
import java.text.NumberFormat;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class LimitsWidget extends AppWidgetProvider {
    private static final String REFRESH = "app.mmlo.tucano.widget.REFRESH";
    private static final Locale BRAZIL = new Locale("pt", "BR");
    private static final int WARNING_PERCENT = 80;
    private static final int HEADER_DP = 44;
    private static final int ROW_DP = 34;
    private static final int DEFAULT_HEIGHT_DP = 180;
    private static final long DAY_MS = 24 * 60 * 60_000L;
    private static final String[] MONTHS = {
        "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho",
        "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
    };

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (REFRESH.equals(intent.getAction())) RefreshJob.runNow(context);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        renderAll(context);
        RefreshJob.schedulePeriodic(context);
        RefreshJob.runNow(context);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        manager.updateAppWidget(id, render(context, options));
    }

    @Override
    public void onDisabled(Context context) {
        RefreshJob.cancel(context);
    }

    static int[] ids(Context context) {
        return AppWidgetManager.getInstance(context)
                .getAppWidgetIds(new ComponentName(context, LimitsWidget.class));
    }

    static void renderAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int id : ids(context))
            manager.updateAppWidget(id, render(context, manager.getAppWidgetOptions(id)));
    }

    private static RemoteViews render(Context context, Bundle options) {
        SharedPreferences store = Api.store(context);
        RemoteViews view = new RemoteViews(context.getPackageName(), R.layout.widget);
        view.removeAllViews(R.id.rows);
        if (!store.contains(Api.TOKEN)) {
            view.setOnClickPendingIntent(R.id.root, openApp(context));
            return message(view, "Toque para conectar ao Tucano");
        }
        view.setOnClickPendingIntent(R.id.root, refresh(context));
        String json = store.getString(Api.LIMITS, null);
        if (json == null) return message(view, "Carregando… Toque para tentar de novo");
        try {
            JSONObject data = new JSONObject(json);
            view.setTextViewText(R.id.title, monthName(data.getString("month")));
            view.setTextViewText(R.id.status, syncedLabel(store.getLong(Api.SYNCED_AT, 0)));
            JSONArray limits = data.getJSONArray("limits");
            if (limits.length() == 0) return message(view, "Nenhum limite neste mês");
            view.setViewVisibility(R.id.message, View.GONE);
            view.setViewVisibility(R.id.rows, View.VISIBLE);
            int height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
            if (height <= 0) height = DEFAULT_HEIGHT_DP;
            int room = Math.max(1, (height - HEADER_DP) / ROW_DP);
            for (int i = 0; i < Math.min(room, limits.length()); i++)
                view.addView(R.id.rows, row(context, limits.getJSONObject(i)));
            int hidden = limits.length() - room;
            if (hidden > 0)
                view.setTextViewText(R.id.title, monthName(data.getString("month")) + " · mais " + hidden);
            return view;
        } catch (JSONException error) {
            return message(view, "Toque para atualizar");
        }
    }

    private static RemoteViews row(Context context, JSONObject limit) throws JSONException {
        long total = limit.getLong("limitCents");
        long used = limit.getLong("usedCents");
        long percent = used * 100 / total;
        int layout = used > total ? R.layout.row_over
                : percent >= WARNING_PERCENT ? R.layout.row_warn : R.layout.row_ok;
        RemoteViews row = new RemoteViews(context.getPackageName(), layout);
        row.setTextViewText(R.id.name, (limit.getString("icon") + " " + limit.getString("name")).trim());
        row.setTextViewText(R.id.rest, used > total
                ? "passou " + money(used - total)
                : used == total ? "chegou no limite" : "restam " + money(total - used));
        row.setProgressBar(R.id.bar, 100, (int) Math.max(0, Math.min(100, percent)), false);
        return row;
    }

    private static RemoteViews message(RemoteViews view, String text) {
        view.setViewVisibility(R.id.rows, View.GONE);
        view.setViewVisibility(R.id.message, View.VISIBLE);
        view.setTextViewText(R.id.message, text);
        return view;
    }

    private static String money(long cents) {
        NumberFormat format = NumberFormat.getCurrencyInstance(BRAZIL);
        format.setMaximumFractionDigits(cents < 1000 ? 2 : 0);
        format.setMinimumFractionDigits(cents < 1000 ? 2 : 0);
        format.setRoundingMode(java.math.RoundingMode.DOWN);
        return format.format(cents / 100.0);
    }

    private static String monthName(String month) {
        return MONTHS[Integer.parseInt(month.substring(5)) - 1];
    }

    private static String syncedLabel(long at) {
        boolean isOld = System.currentTimeMillis() - at > DAY_MS;
        return new SimpleDateFormat(isOld ? "'parado desde' dd/MM" : "HH:mm", BRAZIL).format(new Date(at));
    }

    private static PendingIntent refresh(Context context) {
        Intent intent = new Intent(context, LimitsWidget.class).setAction(REFRESH);
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent openApp(Context context) {
        Intent intent = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
