package com.ljjstudios.crafts;

import com.ljjstudios.crafts.net.CraftsNet;
import com.ljjstudios.crafts.net.CraftsNet.Entry;
import com.ljjstudios.crafts.net.CraftsNet.OpenPayload;
import com.ljjstudios.crafts.net.CraftsNet.StatePayload;
import com.ljjstudios.crafts.net.CraftsNet.TogglePayload;
import net.fabricmc.api.ModInitializer;
import net.fabricmc.fabric.api.command.v2.CommandRegistrationCallback;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerTickEvents;
import net.fabricmc.fabric.api.networking.v1.ServerPlayConnectionEvents;
import net.fabricmc.fabric.api.networking.v1.ServerPlayNetworking;
import net.minecraft.item.ItemStack;
import net.minecraft.network.packet.s2c.play.SynchronizeRecipesS2CPacket;
import net.minecraft.recipe.RecipeEntry;
import net.minecraft.registry.Registries;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.command.CommandManager;
import net.minecraft.server.network.ServerPlayerEntity;
import net.minecraft.util.Identifier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * LJJ Crafts: /crafts abre un panel para activar o desactivar los crafteos de
 * cada mod. Solo lo usan los admins (OP nivel 2).
 *
 * Con el mod instalado en el juego se abre la pantalla propia (buscador,
 * recetas agrupadas por mod). Sin él, se abre el panel tipo cofre.
 */
public class LjjCrafts implements ModInitializer {
    public static final Logger LOG = LoggerFactory.getLogger("LJJ Crafts");
    private static final int CHUNK = 1000;
    private static final Identifier AIR = Identifier.of("minecraft", "air");
    private static final Identifier UNKNOWN = Identifier.of("minecraft", "unknown");

    /** Tick en el que toca actualizar el libro de recetas de todos (0 = nada pendiente). */
    private static int syncAt;

    @Override
    public void onInitialize() {
        CraftsConfig.load();
        CraftsNet.register();

        CommandRegistrationCallback.EVENT.register((dispatcher, registries, environment) ->
                dispatcher.register(CommandManager.literal("crafts")
                        .requires(source -> source.hasPermissionLevel(2))
                        .executes(ctx -> {
                            openFor(ctx.getSource().getPlayerOrThrow());
                            return 1;
                        })));

        ServerPlayNetworking.registerGlobalReceiver(TogglePayload.ID, (payload, context) -> {
            ServerPlayerEntity player = context.player();
            MinecraftServer server = player.getServer();
            if (server == null || !player.hasPermissionLevel(2)) return;
            if (payload.mod()) {
                CraftsConfig.setMod(payload.target(), payload.enable());
            } else {
                Identifier id = Identifier.tryParse(payload.target());
                if (id == null) return;
                CraftsConfig.setRecipe(id, payload.enable());
            }
            ServerPlayNetworking.send(player, new StatePayload(disabledIds(server)));
            // Espera 2 segundos sin cambios antes de mandar las recetas a todos.
            syncAt = server.getTicks() + 40;
        });

        ServerTickEvents.END_SERVER_TICK.register(server -> {
            if (syncAt > 0 && server.getTicks() >= syncAt) {
                syncAt = 0;
                syncRecipes(server);
            }
        });

        // Minecraft manda todas las recetas al entrar y al hacer /reload; justo
        // después se vuelven a mandar sin las desactivadas, para que tampoco
        // salgan en el libro de recetas ni en EMI/JEI.
        ServerPlayConnectionEvents.JOIN.register((handler, sender, server) -> {
            if (CraftsConfig.anyDisabled()) server.execute(() -> sendRecipes(server, handler.player));
        });
        ServerLifecycleEvents.END_DATA_PACK_RELOAD.register((server, resources, success) ->
                server.execute(() -> syncRecipes(server)));
    }

    // ---------- Abrir el panel ----------

    private static void openFor(ServerPlayerEntity player) {
        if (!ServerPlayNetworking.canSend(player, OpenPayload.ID)) {
            CraftsPanel.open(player);
            return;
        }
        List<Entry> all = entries(player.getServer());
        int total = Math.max(1, (all.size() + CHUNK - 1) / CHUNK);
        for (int part = 0; part < total; part++) {
            List<Entry> slice = new ArrayList<>(all.subList(part * CHUNK, Math.min(all.size(), (part + 1) * CHUNK)));
            ServerPlayNetworking.send(player, new OpenPayload(part, total, slice));
        }
    }

    private static List<Entry> entries(MinecraftServer server) {
        List<Entry> list = new ArrayList<>();
        for (RecipeEntry<?> entry : server.getRecipeManager().values()) {
            Identifier item = AIR;
            try {
                ItemStack result = entry.value().getResult(server.getRegistryManager());
                if (result != null && !result.isEmpty()) item = Registries.ITEM.getId(result.getItem());
            } catch (Exception ignored) {
                // Recetas especiales sin resultado fijo
            }
            Identifier type = Registries.RECIPE_TYPE.getId(entry.value().getType());
            list.add(new Entry(entry.id(), item, type == null ? UNKNOWN : type, CraftsConfig.isDisabled(entry.id())));
        }
        list.sort(Comparator.comparing((Entry e) -> e.id().toString()));
        return list;
    }

    private static List<Identifier> disabledIds(MinecraftServer server) {
        List<Identifier> ids = new ArrayList<>();
        for (RecipeEntry<?> entry : server.getRecipeManager().values()) {
            if (CraftsConfig.isDisabled(entry.id())) ids.add(entry.id());
        }
        return ids;
    }

    // ---------- Libro de recetas ----------

    private static SynchronizeRecipesS2CPacket visibleRecipes(MinecraftServer server) {
        List<RecipeEntry<?>> visible = server.getRecipeManager().values().stream()
                .filter(entry -> !CraftsConfig.isDisabled(entry.id()))
                .toList();
        return new SynchronizeRecipesS2CPacket(visible);
    }

    private static void sendRecipes(MinecraftServer server, ServerPlayerEntity player) {
        player.networkHandler.sendPacket(visibleRecipes(server));
    }

    /** Actualiza las recetas que ven todos los jugadores conectados. */
    public static void syncRecipes(MinecraftServer server) {
        server.getPlayerManager().sendToAll(visibleRecipes(server));
    }
}
