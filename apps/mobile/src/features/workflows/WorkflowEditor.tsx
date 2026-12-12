/** A vertical list of steps that edits the same definition as the web builder. */
import {
  ACTIONS,
  DOC_TYPES,
  RECEIVABLE_TYPES,
  TRIGGERS,
  actionsFor,
  isTimed,
  newAction,
  unwrap,
  type WorkflowAction,
  type WorkflowCondition,
  type WorkflowDefinition,
  type WorkflowTrigger,
} from '@flowdocs/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { Button, Card, Chips, ErrorText, Field, Label, Screen } from '../../components/ui';
import { api } from '../../lib/api';

const entries = <T extends string>(record: Record<T, string>) =>
  Object.entries(record) as [T, string][];

const blank: WorkflowDefinition = {
  trigger: { type: 'document.created', doc_type: 'invoice', days: 3 },
  conditions: [],
  actions: [newAction('request_approval')],
};

export function EditWorkflow() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const workflows = useQuery({
    queryKey: ['workflows'],
    queryFn: () => unwrap(api.GET('/api/v1/workflows')),
  });
  const found = workflows.data?.find((w) => w.id === id);
  if (!found) {
    return (
      <Screen>
        <ErrorText error={workflows.error} />
        <Label muted>{workflows.isPending ? 'Loading…' : 'Automation not found.'}</Label>
      </Screen>
    );
  }
  return <Editor key={found.id} id={found.id} name={found.name} start={found.definition} />;
}

export function NewWorkflow() {
  const [start, setStart] = useState<{ name: string; definition: WorkflowDefinition }>();
  const examples = useQuery({
    queryKey: ['workflow-examples'],
    queryFn: () => unwrap(api.GET('/api/v1/workflows/examples')),
  });
  if (start) return <Editor name={start.name} start={start.definition} />;
  return (
    <Screen>
      <ErrorText error={examples.error} />
      {examples.data?.map((e) => (
        <Card key={e.key}>
          <Label bold>{e.name}</Label>
          <Label muted>{e.description}</Label>
          <Button quiet title={`Use: ${e.name}`} onPress={() => setStart(e)} />
        </Card>
      ))}
      <Button title="Start empty" onPress={() => setStart({ name: '', definition: blank })} />
    </Screen>
  );
}

function Editor({ id, name: first, start }: { id?: string; name: string; start: WorkflowDefinition }) {
  const queries = useQueryClient();
  const [name, setName] = useState(first);
  const [trigger, setTrigger] = useState<WorkflowTrigger>(start.trigger);
  const [days, setDays] = useState(String(start.trigger.days));
  const [conditions, setConditions] = useState<WorkflowCondition[]>(start.conditions ?? []);
  const [actions, setActions] = useState<WorkflowAction[]>(start.actions);
  const roles = useQuery({
    queryKey: ['workflow-roles'],
    queryFn: () => unwrap(api.GET('/api/v1/workflows/roles')),
  });
  const done = async () => {
    await queries.invalidateQueries({ queryKey: ['workflows'] });
    router.back();
  };
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name,
        definition: { trigger: { ...trigger, days: Number(days) || 0 }, conditions, actions },
      };
      return id
        ? unwrap(
            api.PUT('/api/v1/workflows/{workflow_id}', {
              params: { path: { workflow_id: id } },
              body,
            }),
          )
        : unwrap(api.POST('/api/v1/workflows', { body }));
    },
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: () =>
      unwrap(
        api.DELETE('/api/v1/workflows/{workflow_id}', { params: { path: { workflow_id: id! } } }),
      ),
    onSuccess: done,
  });
  const editAction = (i: number, change: Partial<WorkflowAction>) =>
    setActions((list) => list.map((a, n) => (n === i ? { ...a, ...change } : a)));

  return (
    <Screen>
      <Field label="Name" value={name} onChangeText={setName} maxLength={120} />

      <Card>
        <Label bold>When</Label>
        <Chips
          label="Trigger"
          options={entries(TRIGGERS)}
          value={trigger.type}
          onChange={(type) => {
            setTrigger({ ...trigger, type });
            setActions((list) => list.filter((a) => actionsFor(type).includes(a.type)));
          }}
        />
        {isTimed(trigger.type) ? (
          <Field label="Days" value={days} onChangeText={setDays} keyboardType="number-pad" />
        ) : (
          <Chips
            label="Document type"
            options={[
              ['any', 'Any document'] as const,
              ...(trigger.type === 'incoming.received'
                ? RECEIVABLE_TYPES
                : (Object.keys(DOC_TYPES) as (keyof typeof DOC_TYPES)[])
              ).map((k) => [k, DOC_TYPES[k].one] as const),
            ]}
            value={trigger.doc_type ?? 'any'}
            onChange={(v) =>
              setTrigger({
                ...trigger,
                doc_type: v === 'any' ? null : (v as WorkflowTrigger['doc_type']),
              })
            }
          />
        )}
      </Card>

      <Card>
        <Label bold>Only if</Label>
        {conditions.map((c, i) => (
          <Card key={i}>
            <Field
              label={c.field === 'total' ? `Total (${c.op})` : `Currency (${c.op})`}
              value={c.value}
              keyboardType={c.field === 'total' ? 'decimal-pad' : 'default'}
              onChangeText={(value) =>
                setConditions(conditions.map((x, n) => (n === i ? { ...x, value } : x)))
              }
            />
            <Button
              quiet
              title="Remove condition"
              onPress={() => setConditions(conditions.filter((_, n) => n !== i))}
            />
          </Card>
        ))}
        <Button
          quiet
          title="Add amount condition"
          onPress={() => setConditions([...conditions, { field: 'total', op: 'gt', value: '100000' }])}
        />
      </Card>

      {actions.map((a, i) => (
        <Card key={i}>
          <Label bold>
            {i === 0 ? 'Then' : 'And then'}: {ACTIONS[a.type]}
          </Label>
          {a.type !== 'email_party' && (
            <Chips
              label={a.type === 'request_approval' ? 'Ask which role' : 'Which role'}
              options={[
                ...(a.type === 'request_approval' ? [['', 'Everyone who can approve'] as const] : []),
                ...(roles.data ?? []).map((r) => [r.id, r.name] as const),
              ]}
              value={a.role_id ?? ''}
              onChange={(v) => editAction(i, { role_id: v || null })}
            />
          )}
          {a.type === 'notify' && (
            <Field label="Message" value={a.message} onChangeText={(message) => editAction(i, { message })} />
          )}
          {a.type === 'email_party' && (
            <>
              <Field label="Subject (optional)" value={a.subject} onChangeText={(subject) => editAction(i, { subject })} />
              <Field label="Message (optional)" value={a.body} multiline onChangeText={(body) => editAction(i, { body })} />
            </>
          )}
          <Button quiet title="Remove step" onPress={() => setActions(actions.filter((_, n) => n !== i))} />
        </Card>
      ))}
      {actionsFor(trigger.type).map((type) => (
        <Button key={type} quiet title={`Add: ${ACTIONS[type]}`} onPress={() => setActions([...actions, newAction(type)])} />
      ))}

      <ErrorText error={save.error ?? remove.error} />
      <Button title="Save automation" busy={save.isPending} onPress={() => save.mutate()} />
      {id && (
        <Button
          quiet
          title="Delete"
          onPress={() =>
            Alert.alert('Delete this automation?', 'Its run history is kept.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Delete', style: 'destructive', onPress: () => remove.mutate() },
            ])
          }
        />
      )}
    </Screen>
  );
}
