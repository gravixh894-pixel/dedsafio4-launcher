package com.ljjstudios.accounts;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonObject;
import net.fabricmc.api.DedicatedServerModInitializer;
import net.fabricmc.fabric.api.networking.v1.ServerPlayConnectionEvents;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.network.ServerPlayNetworkHandler;
import net.minecraft.text.Text;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.SocketAddress;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;

/**
 * Cuando alguien entra al servidor, pregunta a LJJ Accounts si su nombre está
 * registrado y, si lo está, si se conecta desde la IP con la que inició sesión
 * en el launcher. Si no coincide, lo saca del servidor.
 *
 * Configuración: config/ljj-accounts.json (se crea sola la primera vez).
 */
public class LjjAccountsServer implements DedicatedServerModInitializer {
    public static final Logger LOG = LoggerFactory.getLogger("LJJ Accounts");
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();

    private Config config;
    private HttpClient http;

    public static class Config {
        /** Dirección del servicio, por ejemplo https://ljj-accounts.tu-usuario.workers.dev */
        public String url = "";
        /** La misma clave que guardaste con "wrangler secret put SERVER_KEY". */
        public String serverKey = "";
        /** true: nadie entra sin cuenta LJJ. false: solo se protegen los nombres registrados. */
        public boolean requireAccount = false;
        /** Deja entrar sin revisar a quien se conecta desde la misma red del servidor. */
        public boolean allowLan = true;
        /** Si LJJ Accounts no responde: true deja entrar, false saca al jugador. */
        public boolean allowIfServiceDown = false;
        public String kickWrongIp = "Este nombre está protegido por LJJ Accounts.\nAbre el launcher del Dedsafio 4, inicia sesión y vuelve a entrar.";
        public String kickNoAccount = "Necesitas una cuenta LJJ para entrar.\nCréala en el launcher del Dedsafio 4.";
        public String kickServiceDown = "No se pudo comprobar tu cuenta LJJ.\nIntenta de nuevo en un minuto.";
        public String kickNotWhitelisted = "No estás en la lista de jugadores del Dedsafio 4.\nSi crees que es un error, avisa a LJJ Studios.";
    }

    @Override
    public void onInitializeServer() {
        config = loadConfig();
        http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        if (config.url.isBlank() || config.serverKey.isBlank()) {
            LOG.warn("LJJ Accounts está apagado: completa url y serverKey en config/ljj-accounts.json");
            return;
        }
        ServerPlayConnectionEvents.JOIN.register(this::onJoin);
        LOG.info("LJJ Accounts activo ({})", config.url);
    }

    private void onJoin(ServerPlayNetworkHandler handler, net.fabricmc.fabric.api.networking.v1.PacketSender sender, MinecraftServer server) {
        String name = handler.player.getGameProfile().getName();
        InetAddress address = addressOf(handler.getConnectionAddress());
        if (address == null) return;
        if (config.allowLan && (address.isLoopbackAddress() || address.isSiteLocalAddress() || address.isLinkLocalAddress())) return;

        String ip = address.getHostAddress();
        String url = config.url.replaceAll("/+$", "") + "/v1/verify?username=" + enc(name) + "&ip=" + enc(ip);
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(8))
                .header("Authorization", "Bearer " + config.serverKey)
                .GET().build();

        http.sendAsync(request, HttpResponse.BodyHandlers.ofString()).whenComplete((res, err) -> {
            String kick = null;
            if (err != null || res.statusCode() != 200) {
                LOG.warn("No se pudo verificar a {} ({}): {}", name, ip, err != null ? err.toString() : "HTTP " + res.statusCode());
                if (!config.allowIfServiceDown) kick = config.kickServiceDown;
            } else {
                JsonObject body = GSON.fromJson(res.body(), JsonObject.class);
                boolean registered = body.has("registered") && body.get("registered").getAsBoolean();
                boolean allowed = body.has("allowed") && body.get("allowed").getAsBoolean();
                boolean whitelisted = !body.has("whitelisted") || body.get("whitelisted").getAsBoolean();
                if (!whitelisted) {
                    LOG.info("{} no está en la lista blanca del panel", name);
                    kick = config.kickNotWhitelisted;
                } else if (registered && !allowed) {
                    LOG.info("{} entró desde {} pero no coincide con su IP de LJJ Accounts", name, ip);
                    kick = config.kickWrongIp;
                } else if (!registered && config.requireAccount) {
                    kick = config.kickNoAccount;
                }
            }
            if (kick != null) {
                final String message = kick;
                server.execute(() -> {
                    if (!handler.isConnectionOpen()) return;
                    handler.disconnect(Text.literal(message));
                });
            }
        });
    }

    private static InetAddress addressOf(SocketAddress socket) {
        if (socket instanceof InetSocketAddress inet && inet.getAddress() != null) return inet.getAddress();
        return null;
    }

    private static String enc(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }

    private Config loadConfig() {
        Path file = FabricLoader.getInstance().getConfigDir().resolve("ljj-accounts.json");
        try {
            if (Files.exists(file)) {
                Config loaded = GSON.fromJson(Files.readString(file), Config.class);
                if (loaded != null) {
                    Files.writeString(file, GSON.toJson(loaded)); // añade campos nuevos si faltan
                    return loaded;
                }
            }
            Config fresh = new Config();
            Files.createDirectories(file.getParent());
            Files.writeString(file, GSON.toJson(fresh));
            return fresh;
        } catch (IOException | RuntimeException e) {
            LOG.error("No se pudo leer {}: {}", file, e.toString());
            return new Config();
        }
    }
}
