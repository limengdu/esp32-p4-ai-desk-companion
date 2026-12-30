import type { Accessor } from "solid-js";
import { Text, View } from "@pocketjs/framework/solid/components";
import { COLORS } from "../theme.ts";
import type { FacePose } from "../tuantuanMotion.ts";

export function TuantuanFaceOverlay(props: {
  pose: Accessor<FacePose>;
  progress: Accessor<number>;
  onPet: () => void;
  onClose: () => void;
}) {
  const gx = () => props.pose().gazeX * 18;
  const gy = () => props.pose().gazeY * 14;
  const eyeH = () => Math.max(8, Math.round(76 * props.pose().opening));
  const eyeY = () => Math.round((76 - eyeH()) / 2 + gy());

  return (
    <View
      class="absolute w-[640px] h-[400px] bg-[#111329] items-center justify-center flex-col"
      style={{
        insetL: 0,
        insetT: 0,
        translateY: Math.round((1 - props.progress()) * 400),
        zIndex: 50,
      }}
      focusable
      onPress={props.onPet}
    >
      <View
        class="w-[400px] h-[250px] rounded-[46px] bg-[#1d223f] flex-col items-center justify-center relative"
        style={{
          borderColor: COLORS.ice,
          borderWidth: 3,
          translateX: Math.round(props.pose().yaw * 0.6),
          translateY: Math.round(props.pose().pitch * 0.6),
        }}
      >
        {/* Cheeks */}
        <View class="absolute w-[42px] h-[20px] rounded-[10px] bg-[#ff9db8]" style={{ insetL: 44, insetT: 146, opacity: 0.45 }} />
        <View class="absolute w-[42px] h-[20px] rounded-[10px] bg-[#ff9db8]" style={{ insetR: 44, insetT: 146, opacity: 0.45 }} />

        {/* Eyes */}
        <View class="w-[240px] h-[76px] flex-row items-center justify-between">
          <View class="w-[62px] h-[76px] relative">
            <View
              class="absolute w-[62px] rounded-[31px] bg-[#94f1d2]"
              style={{ insetL: gx(), insetT: eyeY(), height: eyeH() }}
            />
          </View>
          <View class="w-[62px] h-[76px] relative">
            <View
              class="absolute w-[62px] rounded-[31px] bg-[#94f1d2]"
              style={{ insetL: gx(), insetT: eyeY(), height: eyeH() }}
            />
          </View>
        </View>

        {/* Mouth */}
        <View
          class="w-[60px] h-[18px] rounded-[9px] mt-[26px]"
          style={{
            borderColor: COLORS.ice,
            borderWidth: 3,
            bgColor: "#00000000",
          }}
        />
      </View>

      <View
        class="mt-[22px] px-[20px] h-[36px] rounded-[18px] bg-[#242840] items-center justify-center active:opacity-80"
        style={{ borderColor: COLORS.edge, borderWidth: 1 }}
        focusable
        onPress={props.onClose}
      >
        <Text class="text-[14px] font-bold text-[#c0c4de]">结束互动</Text>
      </View>
    </View>
  );
}
