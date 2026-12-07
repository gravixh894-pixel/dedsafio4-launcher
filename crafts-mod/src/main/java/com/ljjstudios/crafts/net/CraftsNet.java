package com.ljjstudios.crafts.net;

import io.netty.buffer.ByteBuf;
import net.fabricmc.fabric.api.networking.v1.PayloadTypeRegistry;
import net.minecraft.network.codec.PacketCodec;
import net.minecraft.network.codec.PacketCodecs;
import net.minecraft.network.packet.CustomPayload;
import net.minecraft.util.Identifier;

import java.util.List;

/** Mensajes entre el servidor y la pantalla de /crafts. */
public final class CraftsNet {
    private CraftsNet() {}

    /** Una receta: su id, el item que da, el tipo (mesa, horno...) y si está desactivada. */
    public record Entry(Identifier id, Identifier item, Identifier type, boolean disabled) {
        public static final PacketCodec<ByteBuf, Entry> CODEC = PacketCodec.tuple(
                Identifier.PACKET_CODEC, Entry::id,
                Identifier.PACKET_CODEC, Entry::item,
                Identifier.PACKET_CODEC, Entry::type,
                PacketCodecs.BOOL, Entry::disabled,
                Entry::new);
    }

    /** Servidor → jugador: la lista de recetas, en partes para no pasar el límite de tamaño. */
    public record OpenPayload(int part, int total, List<Entry> entries) implements CustomPayload {
        public static final Id<OpenPayload> ID = new Id<>(Identifier.of("ljj-crafts", "open"));
        public static final PacketCodec<ByteBuf, OpenPayload> CODEC = PacketCodec.tuple(
                PacketCodecs.VAR_INT, OpenPayload::part,
                PacketCodecs.VAR_INT, OpenPayload::total,
                Entry.CODEC.collect(PacketCodecs.toList()), OpenPayload::entries,
                OpenPayload::new);

        @Override
        public Id<? extends CustomPayload> getId() {
            return ID;
        }
    }

    /** Servidor → jugador: qué recetas quedaron desactivadas después de un cambio. */
    public record StatePayload(List<Identifier> disabled) implements CustomPayload {
        public static final Id<StatePayload> ID = new Id<>(Identifier.of("ljj-crafts", "state"));
        public static final PacketCodec<ByteBuf, StatePayload> CODEC =
                Identifier.PACKET_CODEC.collect(PacketCodecs.toList()).xmap(StatePayload::new, StatePayload::disabled);

        @Override
        public Id<? extends CustomPayload> getId() {
            return ID;
        }
    }

    /** Jugador → servidor: activar o desactivar una receta (mod = false) o un mod completo (mod = true). */
    public record TogglePayload(boolean mod, String target, boolean enable) implements CustomPayload {
        public static final Id<TogglePayload> ID = new Id<>(Identifier.of("ljj-crafts", "toggle"));
        public static final PacketCodec<ByteBuf, TogglePayload> CODEC = PacketCodec.tuple(
                PacketCodecs.BOOL, TogglePayload::mod,
                PacketCodecs.STRING, TogglePayload::target,
                PacketCodecs.BOOL, TogglePayload::enable,
                TogglePayload::new);

        @Override
        public Id<? extends CustomPayload> getId() {
            return ID;
        }
    }

    public static void register() {
        PayloadTypeRegistry.playS2C().register(OpenPayload.ID, OpenPayload.CODEC);
        PayloadTypeRegistry.playS2C().register(StatePayload.ID, StatePayload.CODEC);
        PayloadTypeRegistry.playC2S().register(TogglePayload.ID, TogglePayload.CODEC);
    }
}
