"use client";

import { useEffect, useEffectEvent, useOptimistic, useRef, useState } from "react";
import { tagColors, type Tag, type Task } from "@/model";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { AddIcon, CloseIcon, EditIcon, SelectedIcon, TagIcon } from "@/ui/icons";
import { tagColor } from "@/ui/tag-color";
import type { updateTag } from "../actions";
import { useSave } from "../use-save";
import { TaskSection } from "./task-section";
import sectionStyles from "./task-section.module.css";
import styles from "./tags.module.css";

/** Each answers why it was refused, or null when it was saved. */
type TagChanges = {
  add: (name: string) => Promise<string | null>;
  remove: (name: string) => Promise<string | null>;
  /** Changes the tag itself, in every project. */
  change: (tag: Tag, fields: Parameters<typeof updateTag>[2]) => Promise<string | null>;
};

type TagsProps = TagChanges & {
  task: Task;
  /** Every tag there is, to choose from. */
  allTags: Tag[];
  canChange: boolean;
};

/** A task's tags, with a list to choose them from that works like Planner's list of labels. */
export function Tags({ task, allTags, canChange, add, remove, change }: TagsProps) {
  const { refusal, save, clearRefusal } = useSave();
  const [tags, showToggled] = useOptimistic(task.tags, (tags, toggled: Tag) => {
    const others = tags.filter(({ id }) => id !== toggled.id);
    return others.length < tags.length ? others : [...tags, toggled];
  });
  const toggle = (tag: Tag) =>
    save(() => {
      showToggled(tag);
      return tags.some(({ id }) => id === tag.id) ? remove(tag.name) : add(tag.name);
    });
  if (!canChange && tags.length === 0) return null;
  return (
    <TaskSection title="Tags" icon={<TagIcon />} refusal={refusal} onCloseRefusal={clearRefusal}>
      {tags.length > 0 && (
        <ul className={sectionStyles.chips}>
          {tags.map((tag) => (
            <li key={tag.id} className={sectionStyles.tag} style={tagColor(tag.color)}>
              {tag.name}
              {canChange && (
                <button type="button" aria-label={`Remove the tag ${tag.name}`} onClick={() => toggle(tag)}>
                  <CloseIcon />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canChange && <TagPicker tags={tags} allTags={allTags} toggle={toggle} add={add} change={change} />}
    </TaskSection>
  );
}

type TagPickerProps = Pick<TagChanges, "add" | "change"> & {
  /** The ones on the task. */
  tags: Tag[];
  allTags: Tag[];
  toggle: (tag: Tag) => void;
};

/** A button that opens the list of all tags, to put them on the task, take them off, create one or change one. */
function TagPicker({ tags, allTags, toggle, add, change }: TagPickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [editedId, setEditedId] = useState<string | null>(null);
  const edited = allTags.find(({ id }) => id === editedId);
  const picker = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  function close() {
    setIsOpen(false);
    setEditedId(null);
  }

  const closeFromOutside = useEffectEvent((event: PointerEvent) => {
    if (!picker.current!.contains(event.target as Node)) close();
  });
  // Heard wherever the focus is, because otherwise Escape closes the whole task.
  const goBack = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    if (edited) return setEditedId(null);
    close();
    button.current!.focus();
  });
  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (event: PointerEvent) => closeFromOutside(event);
    const onKeyDown = (event: KeyboardEvent) => goBack(event);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen]);

  return (
    <div
      ref={picker}
      onBlur={({ currentTarget, relatedTarget }) => {
        // Tab went on to something else.
        if (relatedTarget && !currentTarget.contains(relatedTarget)) close();
      }}
    >
      <button ref={button} type="button" className={styles.open} aria-expanded={isOpen} onClick={() => (isOpen ? close() : setIsOpen(true))}>
        <AddIcon />
        Add tag
      </button>
      {isOpen && (
        // A click on its plain text moves the focus here, and not to the task around it.
        <div className={styles.panel} role="group" aria-label={edited ? `Change the tag ${edited.name}` : "All tags"} tabIndex={-1}>
          {edited ? (
            <TagForm key={edited.id} tag={edited} save={(fields) => change(edited, fields)} onDone={() => setEditedId(null)} />
          ) : (
            <TagList tags={tags} allTags={allTags} toggle={toggle} add={add} onEdit={({ id }) => setEditedId(id)} />
          )}
        </div>
      )}
    </div>
  );
}

function TagList({ tags, allTags, toggle, add, onEdit }: Omit<TagPickerProps, "change"> & { onEdit: (tag: Tag) => void }) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const name = query.trim();
  const found = allTags.filter((tag) => tag.name.toLowerCase().includes(name.toLowerCase()));
  const exact = found.find((tag) => tag.name.toLowerCase() === name.toLowerCase());
  const isOn = (tag: Tag) => tags.some(({ id }) => id === tag.id);
  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!name || isSaving) return;
          // The button that creates it goes away, and the next name is typed here.
          search.current!.focus();
          if (!exact) return save(() => add(name), () => setQuery(""));
          if (!isOn(exact)) toggle(exact);
          setQuery("");
        }}
      >
        <Field label="Find or create a tag" hideLabel refusal={{ reason: refusal, onClose: clearRefusal }}>
          <input
            ref={search}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find or create a tag"
            autoComplete="off"
            autoFocus
          />
        </Field>
        {name && !exact && <Button disabled={isSaving}>Create “{name}”</Button>}
      </form>
      {found.length > 0 && (
        <ul className={styles.list}>
          {found.map((tag) => (
            <li key={tag.id}>
              <button type="button" className={styles.choice} style={tagColor(tag.color)} aria-pressed={isOn(tag)} onClick={() => toggle(tag)}>
                <span>{tag.name}</span>
                {isOn(tag) && <SelectedIcon />}
              </button>
              <button type="button" className={styles.edit} aria-label={`Change the tag ${tag.name}`} onClick={() => onEdit(tag)}>
                <EditIcon />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

type TagFormProps = {
  tag: Tag;
  save: (fields: Pick<Tag, "name" | "color">) => Promise<string | null>;
  onDone: () => void;
};

/** A tag's name and colour. */
function TagForm({ tag, save: change, onDone }: TagFormProps) {
  const { isSaving, refusal, save, clearRefusal } = useSave();
  const [name, setName] = useState(tag.name);
  const [color, setColor] = useState(tag.color);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save(() => change({ name, color }), onDone);
      }}
    >
      <Field label="Name of the tag" refusal={{ reason: refusal, onClose: clearRefusal }}>
        <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" autoFocus required />
      </Field>
      <fieldset className={styles.colors}>
        <legend>Colour</legend>
        {tagColors.map((choice) => {
          const label = choice.replace("-", " ");
          return (
            <label key={choice} style={tagColor(choice)} title={label}>
              <input type="radio" name="color" aria-label={label} checked={choice === color} onChange={() => setColor(choice)} />
              {choice === color && <SelectedIcon />}
            </label>
          );
        })}
      </fieldset>
      <p>This changes the tag in every project.</p>
      <div className={sectionStyles.change}>
        <Button primary disabled={isSaving}>
          Save
        </Button>
        <Button type="button" onClick={onDone}>
          Back
        </Button>
      </div>
    </form>
  );
}
