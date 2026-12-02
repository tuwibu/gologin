// Re-export RHF surface so workers import forms from a single place. zod-error-map
// (registered globally in main.tsx) supplies i18n validation messages — no per-form setup.
export {
  FormProvider,
  useForm,
  useFormContext,
  useWatch,
  Controller,
  type UseFormReturn,
  type FieldValues,
  type SubmitHandler,
} from 'react-hook-form';
