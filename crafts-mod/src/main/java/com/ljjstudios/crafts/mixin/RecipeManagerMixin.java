package com.ljjstudios.crafts.mixin;

import com.ljjstudios.crafts.CraftsConfig;
import net.minecraft.recipe.RecipeEntry;
import net.minecraft.recipe.RecipeManager;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

import java.util.List;
import java.util.Optional;

/**
 * Bloquea las recetas desactivadas: mesa de crafteo, crafter, hornos,
 * herrería, cortapiedras y cualquier mod que use las recetas de Minecraft.
 */
@Mixin(RecipeManager.class)
public abstract class RecipeManagerMixin {

    @Inject(method = {
            "getFirstMatch(Lnet/minecraft/recipe/RecipeType;Lnet/minecraft/recipe/input/RecipeInput;Lnet/minecraft/world/World;)Ljava/util/Optional;",
            "getFirstMatch(Lnet/minecraft/recipe/RecipeType;Lnet/minecraft/recipe/input/RecipeInput;Lnet/minecraft/world/World;Lnet/minecraft/util/Identifier;)Ljava/util/Optional;",
            "getFirstMatch(Lnet/minecraft/recipe/RecipeType;Lnet/minecraft/recipe/input/RecipeInput;Lnet/minecraft/world/World;Lnet/minecraft/recipe/RecipeEntry;)Ljava/util/Optional;"
    }, at = @At("RETURN"), cancellable = true)
    private void ljjcrafts$blockFirstMatch(CallbackInfoReturnable<Optional<RecipeEntry<?>>> cir) {
        Optional<RecipeEntry<?>> found = cir.getReturnValue();
        if (found != null && found.isPresent() && CraftsConfig.isDisabled(found.get().id())) {
            cir.setReturnValue(Optional.empty());
        }
    }

    @Inject(method = "getAllMatches(Lnet/minecraft/recipe/RecipeType;Lnet/minecraft/recipe/input/RecipeInput;Lnet/minecraft/world/World;)Ljava/util/List;",
            at = @At("RETURN"), cancellable = true, require = 0)
    private void ljjcrafts$blockAllMatches(CallbackInfoReturnable<List<RecipeEntry<?>>> cir) {
        List<RecipeEntry<?>> all = cir.getReturnValue();
        if (all != null && all.stream().anyMatch(e -> CraftsConfig.isDisabled(e.id()))) {
            cir.setReturnValue(all.stream().filter(e -> !CraftsConfig.isDisabled(e.id())).toList());
        }
    }
}
