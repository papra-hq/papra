import type { Tag } from '../tags/tags.types';
import type { TaggingRule, TaggingRuleAction, TaggingRuleCondition } from './tagging-rules.types';

export function aggregateTaggingRules({
  rawTaggingRules,
}: {
  rawTaggingRules: {
    tagging_rules: TaggingRule;
    tagging_rule_conditions: TaggingRuleCondition | null;
    tagging_rule_actions: TaggingRuleAction | null;
    tags: Tag | null;
  }[];
}) {
  const taggingRulesRecord = rawTaggingRules.reduce(
    (acc, rawTaggingRule) => {
      const { id: taggingRuleId } = rawTaggingRule.tagging_rules;

      if (!acc[taggingRuleId]) {
        acc[taggingRuleId] = {
          ...rawTaggingRule.tagging_rules,
          conditions: {},
          actions: {},
        };
      }

      if (rawTaggingRule.tagging_rule_conditions) {
        acc[taggingRuleId].conditions[rawTaggingRule.tagging_rule_conditions.id] =
          rawTaggingRule.tagging_rule_conditions;
      }

      // Omit actions without an in-organization tag, including their raw tag IDs.
      if (
        rawTaggingRule.tagging_rule_actions &&
        rawTaggingRule.tags?.organizationId === rawTaggingRule.tagging_rules.organizationId
      ) {
        const action = {
          ...rawTaggingRule.tagging_rule_actions,
          tag: rawTaggingRule.tags,
        };
        acc[taggingRuleId].actions[rawTaggingRule.tagging_rule_actions.id] = action;
      }

      return acc;
    },
    {} as Record<
      string,
      TaggingRule & {
        conditions: Record<string, TaggingRuleCondition>;
        actions: Record<string, TaggingRuleAction & { tag: Tag }>;
      }
    >,
  );

  return {
    taggingRules: Object.values(taggingRulesRecord).map((taggingRule) => ({
      ...taggingRule,
      conditions: Object.values(taggingRule.conditions),
      actions: Object.values(taggingRule.actions),
    })),
  };
}
