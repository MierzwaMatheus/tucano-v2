package app.mmlo.tucano.widget;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.widget.Button;
import android.widget.TextView;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import org.json.JSONException;

public final class MainActivity extends Activity {
    private static final int BASE64 = Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING;
    private boolean isConnecting;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.main);
        if (state == null) receive(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        receive(intent);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (!isConnecting) showState();
    }

    private void receive(Intent intent) {
        Uri link = intent.getData();
        String code = link == null ? null : link.getQueryParameter("code");
        if (code == null || isConnecting) return;
        isConnecting = true;
        show("Conectando…", "", null, null);
        new Thread(() -> {
            boolean isConnected = false;
            try {
                isConnected = Api.connect(this, code);
                if (isConnected) Api.refresh(this);
            } catch (IOException | JSONException error) {
                isConnected = false;
            }
            LimitsWidget.renderAll(this);
            boolean result = isConnected;
            runOnUiThread(() -> {
                isConnecting = false;
                if (result || Api.store(this).contains(Api.TOKEN)) showState();
                else show("Não conectou", "Confira a internet e tente de novo.", "Tentar de novo", this::signIn);
            });
        }).start();
    }

    private void showState() {
        if (!Api.store(this).contains(Api.TOKEN))
            show("Seus limites na tela inicial", "Entre uma vez no Tucano. Depois é só olhar o widget.", "Conectar", this::signIn);
        else if (LimitsWidget.ids(this).length == 0)
            show("Conectado", "Agora coloque o widget na tela inicial.", "Colocar na tela inicial", this::pin);
        else
            show("Tudo pronto", "Pode fechar. O widget se atualiza sozinho; tocar nele atualiza na hora.", "Fechar", this::finish);
    }

    private void show(String heading, String body, String label, Runnable onClick) {
        ((TextView) findViewById(R.id.heading)).setText(heading);
        ((TextView) findViewById(R.id.body)).setText(body);
        Button action = findViewById(R.id.action);
        action.setVisibility(label == null ? Button.INVISIBLE : Button.VISIBLE);
        action.setText(label);
        action.setOnClickListener(view -> onClick.run());
    }

    private void signIn() {
        byte[] secret = new byte[32];
        new SecureRandom().nextBytes(secret);
        String verifier = Base64.encodeToString(secret, BASE64);
        Api.store(this).edit().putString(Api.VERIFIER, verifier).commit();
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.UTF_8));
            String url = Config.WEB + "/widget?challenge=" + Base64.encodeToString(hash, BASE64);
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (NoSuchAlgorithmException | ActivityNotFoundException error) {
            show("Sem navegador", "Instale um navegador, como o Chrome, e tente de novo.", "Tentar de novo", this::signIn);
        }
    }

    private void pin() {
        AppWidgetManager manager = getSystemService(AppWidgetManager.class);
        boolean isAsked = manager.isRequestPinAppWidgetSupported()
                && manager.requestPinAppWidget(new ComponentName(this, LimitsWidget.class), null, null);
        if (!isAsked)
            show("Coloque o widget", "Segure o dedo na tela inicial, toque em Widgets e escolha Tucano Widget.", "Entendi", this::finish);
    }
}
