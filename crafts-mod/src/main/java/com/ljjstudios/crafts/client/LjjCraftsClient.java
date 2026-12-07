package com.ljjstudios.crafts.client;

import com.ljjstudios.crafts.net.CraftsNet.Entry;
import com.ljjstudios.crafts.net.CraftsNet.OpenPayload;
import com.ljjstudios.crafts.net.CraftsNet.StatePayload;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayNetworking;
import net.minecraft.client.MinecraftClient;

import java.util.ArrayList;
import java.util.List;

/** Parte del mod que corre en el juego del jugador: la pantalla de /crafts. */
public class LjjCraftsClient implements ClientModInitializer {
    private static final List<Entry> buffer = new ArrayList<>();

    @Override
    public void onInitializeClient() {
        ClientPlayNetworking.registerGlobalReceiver(OpenPayload.ID, (payload, context) -> {
            MinecraftClient client = MinecraftClient.getInstance();
            client.execute(() -> {
                if (payload.part() == 0) buffer.clear();
                buffer.addAll(payload.entries());
                if (payload.part() >= payload.total() - 1) {
                    List<Entry> data = new ArrayList<>(buffer);
                    buffer.clear();
                    client.setScreen(new CraftsScreen(data));
                }
            });
        });

        ClientPlayNetworking.registerGlobalReceiver(StatePayload.ID, (payload, context) -> {
            MinecraftClient client = MinecraftClient.getInstance();
            client.execute(() -> {
                if (client.currentScreen instanceof CraftsScreen screen) screen.applyState(payload.disabled());
            });
        });
    }
}
