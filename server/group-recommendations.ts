import type { FoodPreference } from "../meal-data/design/contracts.ts";
import type {
  MealType,
  RecommendInput,
  Recommendation,
} from "../ai-recommendation/src/types.ts";
import { isDisliked, normalizeList } from "../meal-data/recommendation/core.ts";
import { getGroup, type GroupKey, foodNameKey } from "./food-catalog.ts";

export type GroupRecommendation = Omit<Recommendation, "type"> & {
  type: "group";
};

// Explicit menu-name rules, not ingredient/allergen verification or an AI result.
// A dish may belong to several groups. Unknown names remain unclassified.
export function classifyMenu(menu: string): Set<GroupKey> {
  const name = foodNameKey(menu).replace(/굴소스/g, "");
  const groups = new Set<GroupKey>();
  const plantMeat = /콩고기|대체육|식물성고기|비건/.test(name);
  const nonMeatDish =
    /(?:두부|버섯|새송이|표고)(?:함박|스테이크|탕수육)|(?:계란|달걀|메추리알)장조림/.test(
      name,
    );
  const poultry = !plantMeat && /닭|치킨|오리|삼계탕|계육/.test(name);
  const seafood =
    /해물|해산물|생선|새우|오징어|낙지|주꾸미|쭈꾸미|문어|고등어|갈치|삼치|연어|참치|명태|동태|대구|코다리|가자미|임연수|꽁치|장어|바지락|홍합|조개|굴|게살|꽃게|어묵|맛살/.test(
      name,
    );
  const redMeat =
    !plantMeat &&
    (/소고기|쇠고기|돼지|돈육|돈가스|돈까스|돈사태|돈등뼈|돈불|돈채|돈민찌|제육|삼겹|목살|우육|우삼겹|차돌|육회|양고기|양꼬치|순대|소시지|소세지|햄|베이컨|비엔나|너비아니/.test(
      name,
    ) ||
      (!poultry &&
        !seafood &&
        !nonMeatDish &&
        /불고기|갈비|고기|미트볼|떡갈비|함박|장조림|탕수육|수육|보쌈|족발|스테이크|육개장|설렁탕|곰탕/.test(
          name,
        )));
  if (redMeat) groups.add("red-meat");
  if (poultry) groups.add("poultry");
  if (redMeat || poultry) groups.add("meat");
  if (seafood) groups.add("seafood");
  if (
    !redMeat &&
    !poultry &&
    !seafood &&
    /채소|야채|나물|샐러드|상추|깻잎|시금치|콩나물|숙주|브로콜리|양배추|오이|가지|호박|버섯|느타리|도라지|고사리|연근|우엉|무생채|무말랭이|당근|김치|깍두기|단무지|열무|부추|피망|청경채/.test(
      name,
    )
  )
    groups.add("vegetables");
  if (/계란|달걀|에그|오믈렛|메추리알/.test(name)) groups.add("eggs");
  if (/두부|콩자반|콩조림|콩국|비지|청국장|콩고기/.test(name))
    groups.add("beans");
  if (/국수|면|우동|파스타|스파게티|잡채|수제비/.test(name))
    groups.add("noodles");
  if (/밥|라이스|리조또/.test(name)) groups.add("rice");
  return groups;
}

export function prepareGroupPreferences(
  raw: RecommendInput,
  preferences: FoodPreference[],
) {
  const selected = preferences.flatMap((pref) => {
    const group = getGroup(pref.food.id);
    return group ? [{ ...group, preference: pref.preference }] : [];
  });
  const liked = selected.filter((item) => item.preference === "liked");
  const disliked = selected.filter((item) => item.preference === "disliked");
  const specific = preferences.filter((pref) => !getGroup(pref.food.id));
  const input: RecommendInput = {
    ...raw,
    meals: { breakfast: [], lunch: [], dinner: [] },
    liked: specific
      .filter((pref) => pref.preference === "liked")
      .map((pref) => pref.food.name),
    disliked: specific
      .filter((pref) => pref.preference === "disliked")
      .map((pref) => pref.food.name),
  };
  const excluded = normalizeList(input.disliked);
  const excludedMenus: { meal: MealType; menu: string }[] = [];
  const recommendations: GroupRecommendation[] = [];
  for (const meal of ["breakfast", "lunch", "dinner"] as MealType[]) {
    for (const menu of raw.meals[meal]) {
      const matches = classifyMenu(menu);
      if (
        isDisliked(menu, excluded) ||
        disliked.some((group) => matches.has(group.key))
      ) {
        excludedMenus.push({ meal, menu });
        continue;
      }
      // Group exclusions apply to this classified menu only. Turning a matched
      // side such as "김치" into a substring rule would also exclude meat stews.
      input.meals[meal].push(menu);
      // A child label explains a match better than its umbrella parent.
      const group =
        liked.find((group) => group.parent && matches.has(group.key)) ??
        liked.find((group) => matches.has(group.key));
      if (group)
        recommendations.push({
          meal,
          menu,
          matchedFood: group.name,
          type: "group",
          score: 0.85,
          reason: `선호한 '${group.name}' 분류에 맞는 메뉴`,
        });
    }
  }
  return { input, recommendations, excludedMenus };
}
