import type { Accessor } from "solid-js";
import { Text, View } from "@pocketjs/framework/solid/components";
import { COLORS } from "../theme.ts";
import type { FacePose } from "../tuantuanMotion.ts";

const SHELL = "#ddd1eb";
const VISOR = "#382b48";
const CREAM = "#f9f9ff";
const PEACH = "#ffb59e";

function blushColor(mood: string): string {
  switch (mood) {
    case "nod":
      return COLORS.amber;
    case "tilt":
      return COLORS.lilac;
    case "sleepy":
      return "#c2a3ca";
    case "bounce":
      return "#ffa78e";
    default:
      return PEACH;
  }
}

export function TuantuanFaceOverlay(props: {
  pose: Accessor<FacePose>;
  progress: Accessor<number>;
  onPet: () => void;
  onClose: () => void;
}) {
  const scale = () => 0.88 + 0.12 * props.progress();
  const opacity = () => props.progress();
  const gx = () => props.pose().gazeX * 22;
  const gy = () => props.pose().gazeY * 13;
  const eyeH = () => Math.max(5, Math.round(44 * props.pose().opening));
  const headX = () => props.pose().yaw * 0.35;
  const headY = () => props.pose().pitch * 0.5;
  const headRot = () => props.pose().yaw * 0.12;
  const cheek = () => blushColor(props.pose().mood);

  const moodLabel = () => {
    switch (props.pose().mood) {
      case "peek-left":
      case "peek-right":
        return "团团在张望";
      case "nod":
        return "点头";
      case "tilt":
        return "歪头";
      case "sleepy":
        return "有点困了";
      case "bounce":
        return "开心";
      default:
        return "轻点再逗一下";
    }
  };

  return (
    <View
      class="absolute w-[480px] h-[480px] bg-[#111329] flex-col items-center justify-center"
      style={{ insetL: 0, insetT: 0, opacity: opacity(), zIndex: 40 }}
      focusable
      onPress={props.onPet}
    >
      {/* Authentic pastel shell matching device/main.py draw_shell(True) */}
      <View
        class="w-[410px] h-[350px] relative items-center"
        style={{
          scale: scale(),
          translateX: headX(),
          translateY: headY(),
          rotate: headRot(),
        }}
      >
        {/* Antenna */}
        <View
          class="absolute w-[8px] h-[34px] rounded-[4px] bg-[#cdbdff]"
          style={{ insetL: 244, insetT: 14 }}
        />
        <View
          class="absolute w-[22px] h-[22px] rounded-[11px] bg-[#7defc3]"
          style={{ insetL: 237, insetT: 2 }}
        />

        {/* Ears */}
        <View
          class="absolute w-[38px] h-[78px] rounded-[16px] bg-[#cdbdff]"
          style={{ insetL: 10, insetT: 118 }}
        />
        <View
          class="absolute w-[38px] h-[78px] rounded-[16px] bg-[#cdbdff]"
          style={{ insetR: 10, insetT: 118 }}
        />

        {/* Feet */}
        <View
          class="absolute w-[58px] h-[22px] rounded-[11px] bg-[#cdbdff]"
          style={{ insetL: 116, insetT: 320 }}
        />
        <View
          class="absolute w-[58px] h-[22px] rounded-[11px] bg-[#cdbdff]"
          style={{ insetR: 116, insetT: 320 }}
        />

        {/* Body */}
        <View
          class="absolute w-[186px] h-[86px] rounded-[35px] items-center justify-center"
          style={{ insetL: 112, insetT: 242, bgColor: SHELL }}
        >
          <View class="w-[128px] h-[42px] rounded-[17px] bg-[#cdbdff] flex-row items-center justify-center gap-[8px]">
            <View class="w-[9px] h-[10px] rounded-[4px]" style={{ bgColor: VISOR }} />
            <View class="w-[9px] h-[10px] rounded-[4px]" style={{ bgColor: VISOR }} />
            <View class="w-[9px] h-[10px] rounded-[4px]" style={{ bgColor: VISOR }} />
          </View>
        </View>

        {/* Head shell */}
        <View
          class="absolute w-[358px] h-[230px] rounded-[55px] items-center justify-center"
          style={{ insetL: 26, insetT: 38, bgColor: SHELL }}
        >
          {/* Visor */}
          <View
            class="w-[328px] h-[190px] rounded-[46px] relative items-center justify-center"
            style={{ bgColor: VISOR }}
          >
            {/* Eyes */}
            <View class="flex-row items-center justify-center gap-[48px] mb-[26px]">
              <View
                class="w-[74px] rounded-[24px] items-center justify-center relative overflow-hidden"
                style={{
                  height: eyeH(),
                  bgColor: CREAM,
                  translateY: props.pose().mood === "tilt" ? -5 : 0,
                }}
              >
                {eyeH() >= 18 ? (
                  <View
                    class="w-[22px] h-[22px] rounded-[11px] relative"
                    style={{
                      bgColor: VISOR,
                      translateX: gx(),
                      translateY: gy(),
                    }}
                  >
                    <View
                      class="absolute w-[5px] h-[5px] rounded-[3px] bg-[#f9f9ff]"
                      style={{ insetL: 4, insetT: 4 }}
                    />
                  </View>
                ) : null}
              </View>

              <View
                class="w-[74px] rounded-[24px] items-center justify-center relative overflow-hidden"
                style={{
                  height: eyeH(),
                  bgColor: CREAM,
                  translateY: props.pose().mood === "tilt" ? 5 : 0,
                }}
              >
                {eyeH() >= 18 ? (
                  <View
                    class="w-[22px] h-[22px] rounded-[11px] relative"
                    style={{
                      bgColor: VISOR,
                      translateX: gx(),
                      translateY: gy(),
                    }}
                  >
                    <View
                      class="absolute w-[5px] h-[5px] rounded-[3px] bg-[#f9f9ff]"
                      style={{ insetL: 4, insetT: 4 }}
                    />
                  </View>
                ) : null}
              </View>
            </View>

            {/* Cheeks */}
            <View
              class="absolute w-[30px] h-[10px] rounded-[5px]"
              style={{ insetL: 34, insetT: 122, bgColor: cheek() }}
            />
            <View
              class="absolute w-[30px] h-[10px] rounded-[5px]"
              style={{ insetR: 34, insetT: 122, bgColor: cheek() }}
            />

            {/* Smile / sleepy mouth */}
            {props.pose().mood === "sleepy" || props.pose().mood === "bounce" ? (
              <View
                class="absolute rounded-[12px]"
                style={{
                  insetL: 152,
                  insetT: 132,
                  width: 24,
                  height: 24,
                  bgColor: cheek(),
                }}
              />
            ) : (
              <View
                class="absolute w-[38px] h-[18px] rounded-[9px] overflow-hidden"
                style={{ insetL: 145, insetT: 126, bgColor: CREAM }}
              >
                <View
                  class="w-[38px] h-[9px]"
                  style={{ bgColor: VISOR }}
                />
              </View>
            )}
          </View>

          {/* Chin accent bar */}
          <View
            class="absolute w-[54px] h-[6px] rounded-[3px] bg-[#cdbdff]"
            style={{ insetL: 152, insetB: 10 }}
          />
        </View>
      </View>

      <Text class="text-xl font-bold text-[#c0c4de] mt-[2px] mb-[48px]">{moodLabel()}</Text>

      <View
        class="absolute px-[30px] h-[50px] rounded-[25px] bg-[#242840] items-center justify-center active:opacity-80"
        style={{ insetB: 20, borderColor: COLORS.edge, borderWidth: 1 }}
        focusable
        onPress={props.onClose}
      >
        <Text class="text-xl font-bold text-[#f9f9ff]">返回</Text>
      </View>
    </View>
  );
}
